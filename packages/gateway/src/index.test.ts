import { createSha256 } from "@syncengine/canonical";
import { ErrorCodes } from "@syncengine/contracts";
import type { AppDefinition, Authenticator, ConnectionId, Identity, LogEntry, RoomId, Schema, SignedAction } from "@syncengine/contracts";
import { createServer } from "@syncengine/rooms";
import { createMemoryLogStore } from "@syncengine/store";
import { FakeClock, FakeTransport } from "@syncengine/test-kit";
import { decodeMessage, encodeMessage } from "@syncengine/transport";
import type { ProtocolMessage } from "@syncengine/transport";
import { describe, expect, it } from "vitest";
import { createGateway } from "./index.js";
import type { GatewayOptions } from "./index.js";

interface State {
  total: number;
}
interface Act {
  type: "add";
  payload: number;
}
const schema: Schema = { safeParse: () => ({ success: true }) };
const app: AppDefinition<State, Act> = {
  id: "gw",
  version: 1,
  actions: { add: { schema, policy: "strict", paths: () => ["/total"] } },
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};
const ROOM = "r" as RoomId;
const act = (actor: string, id: string, baseSeq: number, payload = 1): SignedAction => ({
  action: { type: "add", payload, actionId: id, baseSeq, actor },
});

const tokens: Record<string, Identity> = {
  alice: { actor: "alice", role: "member" },
  bob: { actor: "bob", role: "member" },
  admin: { actor: "root", role: "admin" },
};
const authenticator: Authenticator = {
  authenticate: async (_conn, request) => (request.credentials ? tokens[request.credentials] : undefined),
};

function setup(extra: Partial<GatewayOptions> = {}) {
  const clock = new FakeClock(1_000);
  const store = createMemoryLogStore();
  const fake = new FakeTransport();
  const server = createServer(app).clock(clock).store(store).hashAlgorithm(createSha256()).build();
  const gateway = createGateway({ transport: fake, server, store, authenticator, ...extra });
  gateway.start();
  const connect = (): ConnectionId => fake.connect();
  const send = (conn: ConnectionId, msg: ProtocolMessage): void => fake.clientSend(conn, encodeMessage(msg));
  const received = (conn: ConnectionId): ProtocolMessage[] =>
    fake.drain(conn).map((raw) => {
      const decoded = decodeMessage(raw);
      if (!decoded.ok) throw new Error(decoded.reason);
      return decoded.message;
    });
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const join = async (conn: ConnectionId, credentials: string): Promise<void> => {
    send(conn, { type: "join", roomId: ROOM, lastSeq: 0, credentials });
    await settle();
    received(conn);
  };
  return { fake, store, server, gateway, connect, send, received, settle, join };
}

describe("gateway", () => {
  it("acks an action and broadcasts the entry to another joined connection", async () => {
    const t = setup();
    const a = t.connect();
    const b = t.connect();
    await t.join(a, "alice");
    await t.join(b, "bob");

    t.send(a, { type: "action", roomId: ROOM, signedAction: act("alice", "a1", 0) });
    await t.settle();

    expect(t.received(a)).toMatchObject([
      { type: "ack", actionId: "a1", seq: 1 },
      { type: "entry", entry: { seq: 1 } },
    ]);
    expect(t.received(b)).toMatchObject([{ type: "entry", entry: { seq: 1 } }]);
    await t.server.close();
  });

  it("overwrites a spoofed actor with the authenticated one", async () => {
    const t = setup();
    const a = t.connect();
    const b = t.connect();
    await t.join(a, "alice");
    await t.join(b, "bob");

    t.send(a, { type: "action", roomId: ROOM, signedAction: act("bob", "a1", 0) });
    await t.settle();

    expect(t.received(a)[0]).toMatchObject({ type: "ack", seq: 1 });
    const entries: LogEntry[] = [];
    for await (const e of t.store.read(ROOM, 1, 1)) entries.push(e);
    expect(entries[0]?.signedAction.action.actor).toBe("alice");
    await t.server.close();
  });

  it("passes the authenticated role to the server", async () => {
    const t = setup();
    const a = t.connect();
    await t.join(a, "admin");
    const room = await t.server.room(ROOM);
    expect(room.roleOf("root")).toBe("admin");
    await t.server.close();
  });

  it("rejects an unauthenticated join and creates no membership", async () => {
    const t = setup();
    const a = t.connect();
    t.send(a, { type: "join", roomId: ROOM, lastSeq: 0 });
    t.send(a, { type: "join", roomId: ROOM, lastSeq: 0, credentials: "bogus" });
    await t.settle();
    expect(t.received(a)).toMatchObject([
      { type: "reject", actionId: "join", rejection: { code: ErrorCodes.FORBIDDEN } },
      { type: "reject", actionId: "join", rejection: { code: ErrorCodes.FORBIDDEN } },
    ]);

    t.send(a, { type: "action", roomId: ROOM, signedAction: act("alice", "a1", 0) });
    await t.settle();
    expect(t.received(a)).toMatchObject([{ type: "reject", actionId: "a1" }]);
    expect((await t.store.head(ROOM)).seq).toBe(0);
    await t.server.close();
  });

  it("rejects an action, replay and nothing else from a connection that never joined", async () => {
    const t = setup();
    const a = t.connect();
    const guest = t.connect();
    await t.join(a, "alice");
    t.send(a, { type: "action", roomId: ROOM, signedAction: act("alice", "a1", 0) });
    t.send(a, { type: "action", roomId: ROOM, signedAction: act("alice", "a2", 0) });
    t.send(guest, { type: "action", roomId: ROOM, signedAction: act("alice", "g1", 1) });
    t.send(guest, { type: "replay", roomId: ROOM, requestId: "q1", seq: 1 });
    t.send(guest, { type: "ephemeral-send", roomId: ROOM, payload: 1 });
    await t.settle();

    expect(t.received(a).find((m) => m.type === "reject" && m.actionId === "a2")).toMatchObject({
      rejection: { ok: false, code: ErrorCodes.CONFLICT },
    });
    expect(t.received(guest)).toMatchObject([
      { type: "reject", actionId: "g1", rejection: { code: ErrorCodes.FORBIDDEN } },
      { type: "reject", actionId: "q1", rejection: { code: ErrorCodes.FORBIDDEN } },
    ]);
    expect((await t.store.head(ROOM)).seq).toBe(1);
    await t.server.close();
  });

  it("rejects a join to an unknown room", async () => {
    const t = setup({ hasRoom: () => false });
    const a = t.connect();
    t.send(a, { type: "join", roomId: ROOM, lastSeq: 0, credentials: "alice" });
    await t.settle();
    expect(t.received(a)).toMatchObject([{ type: "reject", actionId: "join", rejection: { message: "unknown room" } }]);
    expect((await t.store.head(ROOM)).seq).toBe(0);
    await t.server.close();
  });

  it("answers a replay request", async () => {
    const t = setup();
    const a = t.connect();
    await t.join(a, "alice");
    t.send(a, { type: "action", roomId: ROOM, signedAction: act("alice", "a1", 0, 4) });
    await t.settle();
    t.received(a);

    t.send(a, { type: "replay", roomId: ROOM, requestId: "q1", seq: 1 });
    await t.settle();
    expect(t.received(a)).toMatchObject([{ type: "replay-result", requestId: "q1", seq: 1, state: { total: 4 } }]);
    await t.server.close();
  });

  it("routes ephemeral messages to other members without logging them", async () => {
    const t = setup();
    const a = t.connect();
    const b = t.connect();
    await t.join(a, "alice");
    await t.join(b, "bob");

    t.send(a, { type: "ephemeral-send", roomId: ROOM, payload: { cursor: 3 } });
    await t.settle();

    expect(t.received(b)).toMatchObject([{ type: "ephemeral", payload: { cursor: 3 } }]);
    expect(t.received(a)).toEqual([]);
    expect((await t.store.head(ROOM)).seq).toBe(0);
    await t.server.close();
  });

  it("forgets the identity on disconnect", async () => {
    const t = setup();
    const a = t.connect();
    const b = t.connect();
    await t.join(a, "alice");
    await t.join(b, "bob");

    t.fake.drop(b);
    t.send(a, { type: "action", roomId: ROOM, signedAction: act("alice", "a1", 0) });
    await t.settle();
    expect(t.fake.sent(b).some((m) => JSON.stringify(m).includes('"entry"'))).toBe(false);
    expect(t.received(a)).toMatchObject([{ type: "ack" }, { type: "entry" }]);

    // A replacement connection for the same client starts without an identity.
    const b2 = t.fake.reconnect(b);
    t.send(b2, { type: "action", roomId: ROOM, signedAction: act("bob", "b1", 1) });
    await t.settle();
    expect(t.received(b2)).toMatchObject([{ type: "reject", actionId: "b1", rejection: { code: ErrorCodes.FORBIDDEN } }]);
    expect((await t.store.head(ROOM)).seq).toBe(1);
    await t.server.close();
  });

  it("turns a submit failure into a reject instead of crashing, and stop closes connections", async () => {
    const base = setup().server;
    const failing = {
      join: base.join.bind(base),
      submit: async () => {
        throw new Error("lease held elsewhere");
      },
      stateAt: base.stateAt,
      ephemeral: base.ephemeral,
    };
    const t = setup({ server: failing });
    const a = t.connect();
    await t.join(a, "alice");
    t.send(a, { type: "action", roomId: ROOM, signedAction: act("alice", "a1", 0) });
    await t.settle();
    expect(t.received(a)).toMatchObject([{ type: "reject", actionId: "a1", rejection: { ok: false } }]);

    t.gateway.stop();
    expect(t.fake.isOpen(a)).toBe(false);
  });
});