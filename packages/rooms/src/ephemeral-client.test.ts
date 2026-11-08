import { createSha256, rngForEntry } from "@syncengine/canonical";
import { createSyncClient } from "@syncengine/client";
import type {
  AppDefinition,
  ConnectionId,
  Rejection,
  Schema,
  Transport,
  TransportHandler,
  TransportMessage,
} from "@syncengine/contracts";
import { createMemoryLogStore } from "@syncengine/store";
import { FakeClock, FakeTransport } from "@syncengine/test-kit";
import { createMessageTransport, createSession } from "@syncengine/transport";
import { describe, expect, it } from "vitest";
import { createServer } from "./server.js";

interface State {
  total: number;
}
interface Act {
  type: "add";
  payload: number;
}

const schema: Schema = { safeParse: () => ({ success: true }) };
const app: AppDefinition<State, Act> = {
  id: "eph-client",
  version: 1,
  actions: { add: { schema } },
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};

const ROOM = "r";
const sha = createSha256();

/** Client-side transport bound to the server's FakeTransport. */
class ClientLink implements Transport {
  private conn: ConnectionId | undefined;
  private handler: TransportHandler | undefined;
  constructor(
    private readonly fake: FakeTransport,
    private readonly links: Map<ConnectionId, ClientLink>,
  ) {}
  listen(handler: TransportHandler): void {
    this.handler = handler;
    this.conn = this.fake.connect();
    this.links.set(this.conn, this);
    handler.onConnect(this.conn);
  }
  send(_conn: ConnectionId, msg: TransportMessage): void {
    this.fake.clientSend(this.conn as ConnectionId, msg);
  }
  close(): void {
    this.fake.drop(this.conn as ConnectionId);
  }
  deliver(msg: TransportMessage): void {
    this.handler?.onMessage(this.conn as ConnectionId, msg);
  }
}

async function setup(rateLimit = { capacity: 2, refillEvery: 10 }) {
  const clock = new FakeClock(1_000);
  const store = createMemoryLogStore();
  const fake = new FakeTransport();
  const wire = createMessageTransport(fake);
  const server = createServer(app)
    .clock(clock)
    .store(store)
    .hashAlgorithm(sha)
    .ephemeralRateLimit(rateLimit)
    .build();
  const session = createSession({ store, transport: wire, ephemeral: server.ephemeral });
  wire.listen({
    onConnect() {},
    onInvalid() {},
    onClose: (conn) => session.close(conn),
    onMessage(conn, msg) {
      if (msg.type === "join") void session.join(conn, msg);
      else if (msg.type === "ephemeral-send") session.ephemeral(conn, msg);
      else if (msg.type === "action") {
        void server.submit(msg.roomId, msg.signedAction).then((outcome) => {
          const actionId = msg.signedAction.action.actionId;
          if (outcome.ok) {
            wire.send(conn, { type: "ack", roomId: msg.roomId, actionId, seq: outcome.entry.seq });
            session.publish(msg.roomId, outcome.entry);
          } else wire.send(conn, { type: "reject", roomId: msg.roomId, actionId, rejection: outcome });
        });
      }
    },
  });
  const links = new Map<ConnectionId, ClientLink>();
  const settle = async (): Promise<void> => {
    for (let quiet = 0; quiet < 3; ) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      let moved = false;
      for (const [conn, link] of links) {
        for (const msg of fake.drain(conn)) {
          link.deliver(msg);
          moved = true;
        }
      }
      quiet = moved ? 0 : quiet + 1;
    }
  };
  await server.join(ROOM, "alice");
  await server.join(ROOM, "bob");
  const makeClient = (actor: string) => {
    let n = 0;
    return createSyncClient<State, Act>({
      roomId: ROOM,
      actor,
      app,
      rngFor: (seq) => rngForEntry(sha, ROOM, seq),
      newActionId: () => `${actor}-${++n}`,
      scheduler: { schedule: () => () => {} },
      createTransport: () => new ClientLink(fake, links),
    });
  };
  return { clock, store, server, makeClient, settle };
}

describe("ephemeral channel on the client", () => {
  it("delivers between two clients without touching state or the log", async () => {
    const t = await setup();
    const a = t.makeClient("alice");
    const b = t.makeClient("bob");
    const seenByB: unknown[] = [];
    const seenByA: unknown[] = [];
    const changes: number[] = [];
    b.onEphemeral((e) => seenByB.push(e.payload));
    a.onEphemeral((e) => seenByA.push(e.payload));
    b.onChange((_s, seq) => changes.push(seq));

    expect(a.sendEphemeral({ cursor: 1 })).toBe(false); // not joined yet
    a.start();
    b.start();
    await t.settle();

    const done = a.submit({ type: "add", payload: 5 });
    await t.settle();
    expect((await done).ok).toBe(true);
    const stateBefore = b.getState();
    const changesBefore = changes.length;

    expect(a.sendEphemeral({ cursor: [3, 4] })).toBe(true);
    await t.settle();

    expect(seenByB).toEqual([{ cursor: [3, 4] }]);
    expect(seenByA).toEqual([]);
    expect(b.getState()).toEqual(stateBefore);
    expect(changes.length).toBe(changesBefore);
    expect((await t.store.head(ROOM)).seq).toBe(1);
    const lines: string[] = [];
    for await (const line of t.server.exportRoom(ROOM)) lines.push(line);
    expect(lines.join("\n")).not.toContain("cursor");

    // A later action still applies at the right base seq.
    const next = b.submit({ type: "add", payload: 2 });
    await t.settle();
    expect((await next).ok).toBe(true);
    expect(a.getState()).toEqual({ total: 7 });
    a.close();
    b.close();
    await t.server.close();
  });

  it("stops delivering after unsubscribe and reports rate limiting as an ephemeral error", async () => {
    const t = await setup({ capacity: 1, refillEvery: 1000 });
    const a = t.makeClient("alice");
    const b = t.makeClient("bob");
    const seen: unknown[] = [];
    const errors: Rejection[] = [];
    const off = b.onEphemeral((e) => seen.push(e.payload));
    a.onEphemeralError((r) => errors.push(r));
    a.start();
    b.start();
    await t.settle();

    a.sendEphemeral(1);
    a.sendEphemeral(2);
    await t.settle();
    expect(seen).toEqual([1]);
    expect(errors).toMatchObject([{ ok: false, code: "RATE_LIMITED" }]);

    off();
    t.clock.advance(1000);
    a.sendEphemeral(3);
    await t.settle();
    expect(seen).toEqual([1]);
    a.close();
    b.close();
    await t.server.close();
  });
});
