import type { Transport, TransportHandler } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { backoffDelay, createConnection } from "./connection.js";
import type { ConnectionState, Scheduler } from "./connection.js";

class FakeTransport implements Transport {
  handler?: TransportHandler;
  sent: string[] = [];
  closed = false;
  listen(handler: TransportHandler): void {
    this.handler = handler;
  }
  send(_conn: string, msg: string | Uint8Array): void {
    this.sent.push(String(msg));
  }
  close(): void {
    this.closed = true;
  }
}

function setup(lastSeq: () => number = () => 0, credentials?: string) {
  const transports: FakeTransport[] = [];
  const timers: { delay: number; run: () => void; cancelled: boolean }[] = [];
  const scheduler: Scheduler = {
    schedule(delay, run) {
      const t = { delay, run, cancelled: false };
      timers.push(t);
      return () => {
        t.cancelled = true;
      };
    },
  };
  const messages: unknown[] = [];
  const conn = createConnection({
    roomId: "r1",
    lastSeq,
    scheduler,
    ...(credentials !== undefined ? { credentials } : {}),
    backoff: { baseMs: 100, maxMs: 400 },
    createTransport: () => {
      const t = new FakeTransport();
      transports.push(t);
      return t;
    },
    onMessage: (m) => messages.push(m),
  });
  const states: ConnectionState[] = [];
  conn.onStateChange((s) => states.push(s));
  return { conn, transports, timers, states, messages };
}

describe("SyncClient connection", () => {
  it("connects, then sends join with lastSeq", () => {
    const { conn, transports, states } = setup(() => 7);
    conn.start();
    expect(conn.state).toBe("connecting");
    transports[0]!.handler!.onConnect("c");
    expect(conn.state).toBe("joined");
    expect(JSON.parse(transports[0]!.sent[0]!)).toEqual({ type: "join", roomId: "r1", lastSeq: 7 });
    expect(states).toEqual(["connecting", "joined"]);
  });

  it("sends credentials with every join when configured", () => {
    const { conn, transports, timers } = setup(() => 0, "token");
    conn.start();
    transports[0]!.handler!.onConnect("c");
    expect(JSON.parse(transports[0]!.sent[0]!)).toEqual({ type: "join", roomId: "r1", lastSeq: 0, credentials: "token" });
    transports[0]!.handler!.onClose("c");
    timers[0]!.run();
    transports[1]!.handler!.onConnect("c");
    expect(JSON.parse(transports[1]!.sent[0]!).credentials).toBe("token");
  });

  it("reconnects with backoff and rejoins from the latest seq", () => {
    let seq = 3;
    const { conn, transports, timers, states } = setup(() => seq);
    conn.start();
    transports[0]!.handler!.onConnect("c");
    seq = 9;
    transports[0]!.handler!.onClose("c");
    expect(conn.state).toBe("reconnecting");
    expect(timers[0]!.delay).toBe(100);
    timers[0]!.run();
    expect(transports).toHaveLength(2);
    transports[1]!.handler!.onConnect("c");
    expect(JSON.parse(transports[1]!.sent[0]!).lastSeq).toBe(9);
    expect(states).toEqual(["connecting", "joined", "reconnecting", "joined"]);
  });

  it("backs off exponentially on failed attempts and resets after joining", () => {
    const { conn, transports, timers } = setup();
    conn.start();
    transports[0]!.handler!.onClose("c");
    timers[0]!.run();
    transports[1]!.handler!.onClose("c");
    timers[1]!.run();
    transports[2]!.handler!.onClose("c");
    expect(timers.map((t) => t.delay)).toEqual([100, 200, 400]);
    timers[2]!.run();
    transports[3]!.handler!.onConnect("c");
    transports[3]!.handler!.onClose("c");
    expect(timers[3]!.delay).toBe(100);
  });

  it("close cancels retries and ignores stale events", () => {
    const { conn, transports, timers, messages } = setup();
    conn.start();
    transports[0]!.handler!.onConnect("c");
    transports[0]!.handler!.onClose("c");
    conn.close();
    expect(timers[0]!.cancelled).toBe(true);
    expect(conn.state).toBe("closed");
    transports[0]!.handler!.onMessage("c", JSON.stringify({ type: "ping", nonce: "n" }));
    expect(messages).toEqual([]);
  });

  it("forwards server messages to the hook and only sends while joined", () => {
    const { conn, transports, messages } = setup();
    conn.start();
    expect(conn.send({ type: "ping", nonce: "x" })).toBe(false);
    transports[0]!.handler!.onConnect("c");
    transports[0]!.handler!.onMessage("c", JSON.stringify({ type: "ping", nonce: "n" }));
    expect(messages).toEqual([{ type: "ping", nonce: "n" }]);
    expect(conn.send({ type: "pong", nonce: "n" })).toBe(true);
    conn.close();
    expect(transports[0]!.closed).toBe(true);
  });

  it("computes capped, deterministic jitter from an injected source", () => {
    const policy = { baseMs: 100, maxMs: 400, jitter: 0.5 };
    expect(backoffDelay(policy, 0, () => 0.5)).toBe(125);
    expect(backoffDelay(policy, 10, () => 0)).toBe(400);
  });
});
