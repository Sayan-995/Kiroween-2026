import { describe, expect, it } from "vitest";
import type { ConnectionId, RoomId, Transport, TransportHandler, TransportMessage } from "@syncengine/contracts";
import { FakeClock, FakeTransport } from "@syncengine/test-kit";
import { createGateway } from "@syncengine/gateway";
import { createWhiteboardServer } from "../src/server/create-server.js";
import { defaultAuthenticator } from "../src/server/run.js";
import { createWhiteboardClient, type WhiteboardClient } from "../src/client/whiteboard-client.js";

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

function setupPresenceTest() {
  const clock = new FakeClock(1_000);
  const fake = new FakeTransport();
  const { server, store } = createWhiteboardServer({ clock });

  const gateway = createGateway({
    transport: fake,
    server,
    store,
    authenticator: defaultAuthenticator,
  });
  gateway.start();

  const links = new Map<ConnectionId, ClientLink>();
  const roomId = "whiteboard-presence-room" as RoomId;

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

  const makeClient = (actor: string): WhiteboardClient => {
    const client = createWhiteboardClient({
      roomId,
      actor,
      credentials: actor,
      createTransport: () => new ClientLink(fake, links),
      scheduler: { schedule: (_delay, _cb) => () => {} },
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

describe("Whiteboard Presence & Cursors", () => {
  it("relays presence_ping and maintains active participant roster", async () => {
    const env = setupPresenceTest();
    const alice = env.makeClient("alice");
    const bob = env.makeClient("bob");
    await env.settle();

    // Alice broadcasts presence ping
    const sent = alice.sendPresencePing("#10b981");
    expect(sent).toBe(true);

    await env.settle();

    // Bob receives Alice's presence
    const bobPresence = bob.getPeerPresence();
    const aliceEntry = bobPresence.get("alice");
    expect(aliceEntry).toBeDefined();
    expect(aliceEntry?.actor).toBe("alice");
    expect(aliceEntry?.color).toBe("#10b981");
    expect(aliceEntry?.lastSeen).toBeGreaterThan(0);

    // Ledger untouched (still at initial seq 0)
    const head = await env.store.head(env.roomId);
    expect(head?.seq).toBe(0);

    alice.close();
    bob.close();
    env.cleanup();
  });

  it("updates both peerCursors and peerPresence on cursor movement", async () => {
    const env = setupPresenceTest();
    const alice = env.makeClient("alice");
    const bob = env.makeClient("bob");
    await env.settle();

    alice.sendCursor(250, 400, "#ef4444");
    await env.settle();

    // Cursor position in Bob's view
    const cursor = bob.getPeerCursors().get("alice");
    expect(cursor).toBeDefined();
    expect(cursor?.x).toBe(250);
    expect(cursor?.y).toBe(400);
    expect(cursor?.color).toBe("#ef4444");

    // Presence record in Bob's view
    const presence = bob.getPeerPresence().get("alice");
    expect(presence).toBeDefined();
    expect(presence?.cursor?.x).toBe(250);
    expect(presence?.cursor?.y).toBe(400);

    alice.close();
    bob.close();
    env.cleanup();
  });

  it("evicts participant on presence_leave", async () => {
    const env = setupPresenceTest();
    const alice = env.makeClient("alice");
    const bob = env.makeClient("bob");
    await env.settle();

    alice.sendCursor(100, 100, "#3b82f6");
    await env.settle();

    expect(bob.getPeerCursors().get("alice")).toBeDefined();
    expect(bob.getPeerPresence().get("alice")).toBeDefined();

    // Alice leaves room
    alice.sendPresenceLeave();
    await env.settle();

    // Both cursor and presence are immediately cleaned up
    expect(bob.getPeerCursors().get("alice")).toBeUndefined();
    expect(bob.getPeerPresence().get("alice")).toBeUndefined();

    alice.close();
    bob.close();
    env.cleanup();
  });
});
