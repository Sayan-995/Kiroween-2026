import { describe, expect, it } from "vitest";
import type { Authenticator, ConnectionId, RoomId, Transport, TransportHandler, TransportMessage } from "@syncengine/contracts";
import { FakeClock, FakeTransport } from "@syncengine/test-kit";
import { createGateway } from "@syncengine/gateway";
import { createWhiteboardServer } from "../src/server/create-server.js";
import { prefixAuthenticator } from "./prefix-authenticator.js";
import { createRoomAuthenticator } from "../src/server/room-auth.js";
import { createWhiteboardClient, type WhiteboardClient, type WhiteboardClientOptions } from "../src/client/whiteboard-client.js";
import type { Shape } from "../src/domain/types.js";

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

function setupTestEnvironment(authenticator: Authenticator = prefixAuthenticator) {
  const clock = new FakeClock(1_000);
  const fake = new FakeTransport();
  const { server, store } = createWhiteboardServer({ clock });

  const gateway = createGateway({
    transport: fake,
    server,
    store,
    authenticator,
  });
  gateway.start();

  const links = new Map<ConnectionId, ClientLink>();
  const roomId = "whiteboard-test-room" as RoomId;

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

  const makeClient = (actor: string, credentials = actor, extra: Partial<WhiteboardClientOptions> = {}): WhiteboardClient => {
    const client = createWhiteboardClient({
      ...extra,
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

const sampleRect: Shape = {
  id: "shape-1",
  kind: "rectangle",
  x: 50,
  y: 60,
  width: 120,
  height: 80,
  color: "#3b82f6",
  label: "Client Test Box",
  createdAt: 0,
  createdBy: "alice",
};

describe("WhiteboardClient", () => {
  it("creates shapes and mirrors authoritative state across multiple clients", async () => {
    const env = setupTestEnvironment();
    const alice = env.makeClient("alice");
    const bob = env.makeClient("bob");

    await env.settle();

    // Alice creates a rectangle
    const res = await alice.createShape(sampleRect);
    expect(res.ok).toBe(true);

    await env.settle();

    // Both Alice and Bob's mirrors reflect the new shape
    expect(alice.getState().shapes["shape-1"]).toBeDefined();
    expect(bob.getState().shapes["shape-1"]).toBeDefined();
    expect(bob.getState().shapes["shape-1"]?.label).toBe("Client Test Box");
    // Bob's history knows who created it, from the log entries his mirror applied
    const steps = bob.history.shapeHistory(bob.getState().shapes["shape-1"]!);
    expect(steps.map((st) => [st.actor, st.type])).toEqual([["alice", "create_shape"]]);

    alice.close();
    bob.close();
    env.cleanup();
  });

  it("relays ephemeral drag preview without touching the authoritative ledger", async () => {
    const env = setupTestEnvironment();
    const alice = env.makeClient("alice");
    const bob = env.makeClient("bob");
    await env.settle();

    await alice.createShape(sampleRect);
    await env.settle();

    const initialSeq = (await env.store.head(env.roomId))?.seq ?? 0;

    // Alice broadcasts an ephemeral drag preview
    const sent = alice.sendDragPreview("shape-1", 200, 250);
    expect(sent).toBe(true);

    await env.settle();

    // Bob receives the ghost preview
    const bobPreviews = bob.getPeerDragPreviews();
    const preview = bobPreviews.get("shape-1");
    expect(preview).toBeDefined();
    expect(preview?.x).toBe(200);
    expect(preview?.y).toBe(250);
    expect(preview?.actor).toBe("alice");

    // The authoritative ledger entries MUST NOT increase
    const afterSeq = (await env.store.head(env.roomId))?.seq ?? 0;
    expect(afterSeq).toBe(initialSeq);

    alice.close();
    bob.close();
    env.cleanup();
  });

  it("relays ephemeral cursor positions between clients", async () => {
    const env = setupTestEnvironment();
    const alice = env.makeClient("alice");
    const bob = env.makeClient("bob");
    await env.settle();

    alice.sendCursor(450, 320, "#ef4444");
    await env.settle();

    const bobCursors = bob.getPeerCursors();
    const aliceCursor = bobCursors.get("alice");
    expect(aliceCursor).toBeDefined();
    expect(aliceCursor?.x).toBe(450);
    expect(aliceCursor?.y).toBe(320);
    expect(aliceCursor?.color).toBe("#ef4444");

    alice.close();
    bob.close();
    env.cleanup();
  });

  it("coordinates full drag lifecycle: startDrag -> sendDragPreview -> endDrag", async () => {
    const env = setupTestEnvironment();
    const alice = env.makeClient("alice");
    const bob = env.makeClient("bob");
    await env.settle();

    await alice.createShape(sampleRect);
    await env.settle();

    // 1. startDrag claims the shape
    const claimRes = await alice.startDrag("shape-1");
    expect(claimRes.ok).toBe(true);
    await env.settle();

    expect(alice.getState().claims["shape-1"]?.actor).toBe("alice");
    expect(bob.getState().claims["shape-1"]?.actor).toBe("alice");

    // 2. sendDragPreview broadcasts ephemeral position
    alice.sendDragPreview("shape-1", 70, 80);
    await env.settle();
    expect(bob.getPeerDragPreviews().get("shape-1")?.x).toBe(70);

    // 3. endDrag commits settled position and releases claim
    const endRes = await alice.endDrag("shape-1", 20, 20); // dx = 20, dy = 20
    expect(endRes.ok).toBe(true);
    await env.settle();

    // Settled shape updated in authoritative state
    expect(bob.getState().shapes["shape-1"]?.x).toBe(70); // 50 + 20
    expect(bob.getState().shapes["shape-1"]?.y).toBe(80); // 60 + 20

    // Claim released
    expect(bob.getState().claims["shape-1"]).toBeUndefined();

    // Ghost preview purged from peer
    expect(bob.getPeerDragPreviews().get("shape-1")).toBeUndefined();

    alice.close();
    bob.close();
    env.cleanup();
  });

  it("handles cancelDrag by releasing claim without moving shape", async () => {
    const env = setupTestEnvironment();
    const alice = env.makeClient("alice");
    const bob = env.makeClient("bob");
    await env.settle();

    await alice.createShape(sampleRect);
    await env.settle();

    await alice.startDrag("shape-1");
    alice.sendDragPreview("shape-1", 100, 100);
    await env.settle();

    expect(bob.getState().claims["shape-1"]?.actor).toBe("alice");
    expect(bob.getPeerDragPreviews().get("shape-1")).toBeDefined();

    await alice.cancelDrag("shape-1");
    await env.settle();

    // Position did NOT change
    expect(bob.getState().shapes["shape-1"]?.x).toBe(50);
    expect(bob.getState().shapes["shape-1"]?.y).toBe(60);

    // Claim released & preview removed
    expect(bob.getState().claims["shape-1"]).toBeUndefined();
    expect(bob.getPeerDragPreviews().get("shape-1")).toBeUndefined();

    alice.close();
    bob.close();
    env.cleanup();
  });

  it("blocks concurrent modification when shape is claimed by another user", async () => {
    const env = setupTestEnvironment();
    const alice = env.makeClient("alice");
    const bob = env.makeClient("bob");
    await env.settle();

    await alice.createShape(sampleRect);
    await env.settle();

    // Alice claims the shape
    await alice.startDrag("shape-1");
    await env.settle();

    // Bob tries to move shape-1 while Alice holds the claim -> Rejected
    const bobMoveRes = await bob.moveShape("shape-1", 10, 10);
    expect(bobMoveRes.ok).toBe(false);

    // Bob tries to claim shape-1 -> Rejected
    const bobClaimRes = await bob.startDrag("shape-1");
    expect(bobClaimRes.ok).toBe(false);

    // Alice releases drag
    await alice.endDrag("shape-1", 0, 0);
    await env.settle();

    // Now Bob can claim and move it
    const bobMoveAfter = await bob.moveShape("shape-1", 10, 10);
    expect(bobMoveAfter.ok).toBe(true);

    alice.close();
    bob.close();
    env.cleanup();
  });

  it("leaves no claim when the drag is released before the claim is granted", async () => {
    const env = setupTestEnvironment();
    const alice = env.makeClient("alice");
    const bob = env.makeClient("bob");
    await env.settle();
    await alice.createShape(sampleRect);
    await env.settle();

    // A quick click: the release goes out before the claim's ack comes back.
    const claim = alice.startDrag("shape-1");
    const release = alice.releaseElement("shape-1");
    expect((await claim).ok).toBe(true);
    expect((await release).ok).toBe(true);
    await env.settle();

    expect(alice.getState().claims["shape-1"]).toBeUndefined();
    expect(bob.getState().claims["shape-1"]).toBeUndefined();
    alice.close();
    bob.close();
    env.cleanup();
  });

  it("reports a refused join through onJoinRefused", async () => {
    const env = setupTestEnvironment(createRoomAuthenticator());
    const reasons: string[] = [];
    const client = env.makeClient("bob", "not json");
    client.onJoinRefused((r) => reasons.push(r));
    await env.settle();
    expect(reasons).toEqual(["invalid credentials"]);
    client.close();
    env.cleanup();
  });

  it("uses platform UUIDs for action IDs unless newActionId is injected", async () => {
    const env = setupTestEnvironment();
    const plain = env.makeClient("alice");
    const injected = env.makeClient("bob", "bob", { newActionId: () => "fixed-1" });
    await env.settle();
    const a = await plain.createShape(sampleRect);
    const b = await injected.createShape({ ...sampleRect, id: "shape-2" });
    expect(a.actionId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(b.actionId).toBe("fixed-1");
    plain.close();
    injected.close();
    env.cleanup();
  });

  it("applies a drag sent in one go: claim, move and release without waiting for the claim", async () => {
    const env = setupTestEnvironment();
    const alice = env.makeClient("alice");
    const bob = env.makeClient("bob");
    await env.settle();
    await alice.createShape(sampleRect);
    await env.settle();

    // The drag starts before the claim comes back; pointer-up sends the move and release right behind it.
    const claim = alice.startDrag("shape-1");
    const move = alice.endDrag("shape-1", 30, -10);
    expect((await claim).ok).toBe(true);
    expect((await move).ok).toBe(true);
    await env.settle();

    expect(bob.getState().shapes["shape-1"]).toMatchObject({ x: sampleRect.x + 30, y: sampleRect.y - 10 });
    expect(bob.getState().claims["shape-1"]).toBeUndefined();
    alice.close();
    bob.close();
    env.cleanup();
  });
});
