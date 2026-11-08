import { createSha256 } from "@syncengine/canonical";
import type { AppDefinition, Schema } from "@syncengine/contracts";
import { createMemoryLogStore } from "@syncengine/store";
import { FakeClock, FakeTransport } from "@syncengine/test-kit";
import { createMessageTransport, decodeMessage, encodeMessage, type ProtocolMessage } from "@syncengine/transport";
import { createSession } from "@syncengine/transport";
import { describe, expect, it } from "vitest";
import { createServer } from "./server.js";

const schema: Schema = { safeParse: () => ({ success: true }) };
const app: AppDefinition<{ n: number }, { type: "inc"; payload: number }> = {
  id: "eph",
  version: 1,
  actions: { inc: { schema } },
  initialState: () => ({ n: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ n: s.n + a.payload }),
};

function setup(rateLimit = { capacity: 2, refillEvery: 10 }) {
  const clock = new FakeClock(0);
  const store = createMemoryLogStore();
  const fake = new FakeTransport();
  const wire = createMessageTransport(fake);
  const server = createServer(app)
    .clock(clock)
    .store(store)
    .hashAlgorithm(createSha256())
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
    },
  });
  const client = (room: string) => {
    const conn = fake.connect();
    const send = (m: ProtocolMessage): void => fake.clientSend(conn, encodeMessage(m));
    const received = (): ProtocolMessage[] =>
      fake.drain(conn).map((raw) => {
        const d = decodeMessage(raw);
        if (!d.ok) throw new Error(d.reason);
        return d.message;
      });
    send({ type: "join", roomId: room, lastSeq: 0 });
    return { conn, send, received };
  };
  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
  return { clock, store, fake, server, client, settle };
}

const ping = (room: string, payload: unknown): ProtocolMessage => ({ type: "ephemeral-send", roomId: room, payload });

describe("ephemeral routing", () => {
  it("delivers to other members of the room, not the sender or other rooms", async () => {
    const t = setup();
    const a = t.client("r1");
    const b = t.client("r1");
    const other = t.client("r2");
    await t.settle();
    a.received();
    b.received();
    other.received();

    a.send(ping("r1", { cursor: [1, 2] }));
    expect(b.received()).toEqual([{ type: "ephemeral", roomId: "r1", from: a.conn, payload: { cursor: [1, 2] } }]);
    expect(a.received()).toEqual([]);
    expect(other.received()).toEqual([]);
  });

  it("rate-limits per sender and refills with the injected clock", async () => {
    const t = setup({ capacity: 2, refillEvery: 10 });
    const a = t.client("r");
    const b = t.client("r");
    await t.settle();
    a.received();
    b.received();

    for (let i = 0; i < 3; i += 1) a.send(ping("r", i));
    expect(b.received().map((m) => (m as { payload: unknown }).payload)).toEqual([0, 1]);
    expect(a.received()).toMatchObject([{ type: "reject", actionId: "ephemeral", rejection: { code: "RATE_LIMITED" } }]);

    // Another sender has its own bucket.
    b.send(ping("r", "b"));
    expect(a.received()).toMatchObject([{ type: "ephemeral", payload: "b" }]);

    t.clock.advance(10);
    a.send(ping("r", 3));
    expect(b.received()).toMatchObject([{ payload: 3 }]);
  });

  it("rejects senders that have not joined the room, and malformed envelopes", async () => {
    const t = setup();
    const a = t.client("r1");
    await t.settle();
    a.received();
    a.send(ping("r2", 1));
    expect(a.received()).toMatchObject([{ type: "reject", rejection: { ok: false } }]);
    expect(decodeMessage('{"type":"ephemeral-send","roomId":"r"}').ok).toBe(false);
    expect(decodeMessage('{"type":"ephemeral-send","payload":1}').ok).toBe(false);
  });

  it("never reaches the log or the room state", async () => {
    const t = setup();
    const a = t.client("r");
    t.client("r");
    await t.settle();
    for (let i = 0; i < 2; i += 1) a.send(ping("r", i));
    expect((await t.store.head("r")).seq).toBe(0);
    expect(await t.server.room("r").then((r) => r.state)).toEqual({ n: 0 });
    const lines: string[] = [];
    for await (const line of t.server.exportRoom("r")) lines.push(line);
    expect(lines.join("\n")).not.toContain("cursor");

  });

  it("drops membership and the rate-limit bucket when a connection closes", async () => {
    const t = setup({ capacity: 1, refillEvery: 1000 });
    const a = t.client("r");
    const b = t.client("r");
    await t.settle();
    a.received();
    b.received();
    a.send(ping("r", 1));
    expect(b.received()).toHaveLength(1);

    // Once b is gone nothing is delivered to it, and a later join does not see old traffic.
    t.fake.drop(b.conn);
    t.fake.drop(a.conn);
    const c = t.client("r");
    const d = t.client("r");
    await t.settle();
    expect(c.received().filter((m) => m.type === "ephemeral")).toEqual([]);
    d.received();
    c.send(ping("r", 3));
    expect(d.received()).toMatchObject([{ payload: 3 }]);
  });
});
