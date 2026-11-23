import { describe, expect, it } from "vitest";
import type { ConnectionId, RoomId, Transport, TransportHandler, TransportMessage } from "@syncengine/contracts";
import { FakeClock, FakeTransport } from "@syncengine/test-kit";
import { createGateway } from "@syncengine/gateway";
import { createWhiteboardServer } from "../src/server/create-server.js";
import { prefixAuthenticator } from "./prefix-authenticator.js";
import { createWhiteboardClient, type WhiteboardClient } from "../src/client/whiteboard-client.js";
import type { Shape, WhiteboardState } from "../src/domain/types.js";
import { generateDiagramOutline, getDiagramStats } from "../src/domain/summary.js";

class ClientLink implements Transport {
  public conn: ConnectionId | undefined;
  private handler: TransportHandler | undefined;

  constructor(
    private readonly fake: FakeTransport,
    private readonly links: Map<ConnectionId, ClientLink>
  ) {}

  listen(handler: TransportHandler): void {
    this.handler = handler;
    this.conn = this.fake.connect();
    this.links.set(this.conn, this);
    handler.onConnect(this.conn);
  }

  send(_conn: ConnectionId, msg: TransportMessage): void {
    if (this.conn) this.fake.clientSend(this.conn, msg);
  }

  close(): void {
    if (this.conn) {
      this.fake.drop(this.conn);
      this.links.delete(this.conn);
    }
  }

  deliver(msg: TransportMessage): void {
    if (this.conn && this.handler) {
      this.handler.onMessage(this.conn, msg);
    }
  }
}

function setupSummaryTest() {
  const clock = new FakeClock(1_000);
  const fake = new FakeTransport();
  const { server, store } = createWhiteboardServer({ clock });

  const gateway = createGateway({
    transport: fake,
    server,
    store,
    authenticator: prefixAuthenticator,
  });
  gateway.start();

  const links = new Map<ConnectionId, ClientLink>();
  const roomId = "whiteboard-summary-room" as RoomId;

  const pump = (): boolean => {
    let moved = false;
    for (const [conn, link] of links) {
      for (const msg of fake.drain(conn)) {
        link.deliver(msg);
        moved = true;
      }
    }
    return moved;
  };

  const timer = setInterval(pump, 5);

  const settle = async (): Promise<void> => {
    for (let quiet = 0; quiet < 4; ) {
      await new Promise<void>((resolve) => setTimeout(resolve, 10));
      const moved = pump();
      quiet = moved ? 0 : quiet + 1;
    }
  };

  const makeClient = (actor: string, credentials = actor): WhiteboardClient => {
    const client = createWhiteboardClient({
      roomId,
      actor,
      credentials,
      createTransport: () => new ClientLink(fake, links),
      scheduler: { schedule: () => () => {} },
    });
    client.start();
    return client;
  };

  const cleanup = () => {
    clearInterval(timer);
    gateway.stop();
  };

  return { clock, store, gateway, makeClient, settle, cleanup, roomId };
}

describe("Whiteboard Summary & History Replay", () => {
  it("formats empty diagram outline", () => {
    const emptyState: WhiteboardState = { shapes: {}, claims: {}, deletedShapes: {} };
    const outline = generateDiagramOutline(emptyState);
    expect(outline).toContain("Empty canvas");
  });

  it("formats structured outline with shapes, connectors, and notes", () => {
    const state: WhiteboardState = {
      shapes: {
        "box-1": {
          id: "box-1",
          kind: "rectangle",
          x: 10,
          y: 20,
          width: 100,
          height: 50,
          color: "#3b82f6",
          label: "Auth API",
          createdAt: 1,
          createdBy: "alice",
        },
        "box-2": {
          id: "box-2",
          kind: "rectangle",
          x: 200,
          y: 20,
          width: 100,
          height: 50,
          color: "#10b981",
          label: "Database",
          createdAt: 2,
          createdBy: "alice",
        },
        "conn-1": {
          id: "conn-1",
          kind: "connector",
          fromShapeId: "box-1",
          toShapeId: "box-2",
          x: 10,
          y: 20,
          width: 290,
          height: 50,
          color: "#64748b",
          label: "queries",
          createdAt: 3,
          createdBy: "alice",
        },
        "note-1": {
          id: "note-1",
          kind: "sticky_note",
          x: 50,
          y: 150,
          width: 120,
          height: 120,
          color: "#fef08a",
          label: "Add rate limiting",
          createdAt: 4,
          createdBy: "bob",
        },
      },
      claims: {},
      deletedShapes: {},
    };

    const stats = getDiagramStats(state);
    expect(stats.totalShapes).toBe(4);
    expect(stats.rectangleCount).toBe(2);
    expect(stats.connectorCount).toBe(1);
    expect(stats.stickyCount).toBe(1);

    const outline = generateDiagramOutline(state);
    expect(outline).toContain('- [Box] "Auth API"');
    expect(outline).toContain('└── connects to ──> "Database" via "queries"');
    expect(outline).toContain('- [Sticky Note] "Add rate limiting"');
    expect(outline).toContain("Total Elements: 4");
  });

  it("requests historical replay and performs append-only board restore", async () => {
    const env = setupSummaryTest();
    // The test authenticator grants host by the "host" name prefix
    const host = env.makeClient("host-alice", "host-alice");
    const editor = env.makeClient("bob", "bob");
    await env.settle();

    // 1. Seq 1: Host creates Shape 1
    const shape1: Shape = {
      id: "shape-1",
      kind: "rectangle",
      x: 10,
      y: 10,
      width: 100,
      height: 60,
      color: "#3b82f6",
      label: "Initial Box",
      createdAt: 1000,
      createdBy: "host-alice",
    };
    await host.createShape(shape1);
    await env.settle();
    expect(host.getHeadSeq()).toBe(1);

    // 2. Seq 2: Editor creates Shape 2
    const shape2: Shape = {
      id: "shape-2",
      kind: "rectangle",
      x: 150,
      y: 10,
      width: 100,
      height: 60,
      color: "#10b981",
      label: "Second Box",
      createdAt: 1001,
      createdBy: "bob",
    };
    await editor.createShape(shape2);
    await env.settle();
    expect(host.getHeadSeq()).toBe(2);
    expect(editor.getState().shapes["shape-2"]).toBeDefined();

    // 3. Request historical replay at Seq 1 (before shape-2 existed)
    const replayRes = await host.requestReplay(1);
    expect(replayRes.ok).toBe(true);
    if (replayRes.ok) {
      expect(replayRes.state.shapes["shape-1"]).toBeDefined();
      expect(replayRes.state.shapes["shape-2"]).toBeUndefined();

      // 4. Host restores board to Seq 1 state (becomes Seq 3 in append-only log)
      const restoreRes = await host.restoreBoard(1, replayRes.state);
      expect(restoreRes.ok).toBe(true);
      await env.settle();

      // Board is restored: shape-2 is gone, shape-1 remains
      expect(editor.getState().shapes["shape-1"]).toBeDefined();
      expect(editor.getState().shapes["shape-2"]).toBeUndefined();

      // Total log entries = 3 (append-only history is intact!)
      const head = await env.store.head(env.roomId);
      expect(head?.seq).toBe(3);
    }

    host.close();
    editor.close();
    env.cleanup();
  });

  it("rejects a restore whose snapshot holds an invalid shape, without logging it", async () => {
    const env = setupSummaryTest();
    const host = env.makeClient("host-alice", "host-alice");
    await env.settle();
    const bad = { shapes: { a: { id: "a", kind: "blob", width: -1 } }, claims: {}, deletedShapes: {} } as unknown as WhiteboardState;
    const res = await host.restoreBoard(0, bad);
    expect(res.ok).toBe(false);
    await env.settle();
    expect((await env.store.head(env.roomId))?.seq ?? 0).toBe(0);
    host.close();
    env.cleanup();
  });
});
