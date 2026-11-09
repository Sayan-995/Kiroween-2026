import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ConnectionId, TransportMessage } from "@syncengine/contracts";
import { FakeTransport } from "./fake-transport.js";

function recorder(): {
  events: string[];
  received: Array<[ConnectionId, TransportMessage]>;
  handler: Parameters<FakeTransport["listen"]>[0];
} {
  const events: string[] = [];
  const received: Array<[ConnectionId, TransportMessage]> = [];
  return {
    events,
    received,
    handler: {
      onConnect: (c) => events.push(`connect:${c}`),
      onMessage: (c, m) => {
        received.push([c, m]);
      },
      onClose: (c) => events.push(`close:${c}`),
    },
  };
}

describe("FakeTransport", () => {
  it("opens connections with deterministic ids and delivers client messages", () => {
    const t = new FakeTransport();
    const r = recorder();
    t.listen(r.handler);
    const a = t.connect();
    const b = t.connect();
    t.clientSend(a, "hi");
    t.clientSend(b, new Uint8Array([1]));
    expect([a, b]).toEqual(["conn-1", "conn-2"]);
    expect(r.events).toEqual(["connect:conn-1", "connect:conn-2"]);
    expect(r.received).toEqual([
      ["conn-1", "hi"],
      ["conn-2", new Uint8Array([1])],
    ]);
  });

  it("records engine sends per connection and globally, and drains", () => {
    const t = new FakeTransport();
    t.listen(recorder().handler);
    const a = t.connect();
    const b = t.connect();
    t.send(a, "1");
    t.send(b, "2");
    t.send(a, "3");
    expect(t.sent(a)).toEqual(["1", "3"]);
    expect(t.allSent().map((s) => s.conn)).toEqual([a, b, a]);
    expect(t.drain(a)).toEqual(["1", "3"]);
    expect(t.sent(a)).toEqual([]);
    expect(t.allSent()).toHaveLength(3);
  });

  it("drop and close each report onClose once and stop delivery", () => {
    const t = new FakeTransport();
    const r = recorder();
    t.listen(r.handler);
    const a = t.connect();
    const b = t.connect();
    t.drop(a);
    t.drop(a);
    t.close(b);
    t.close(b);
    expect(r.events.filter((e) => e.startsWith("close:"))).toEqual(["close:conn-1", "close:conn-2"]);
    expect(t.isOpen(a)).toBe(false);
    expect(() => t.clientSend(a, "x")).toThrow();
    t.send(a, "late");
    expect(t.allSent()).toEqual([]);
  });

  it("reconnect drops the old connection and links a new one", () => {
    const t = new FakeTransport();
    const r = recorder();
    t.listen(r.handler);
    const a = t.connect();
    const a2 = t.reconnect(a);
    expect(a2).not.toBe(a);
    expect(t.previousOf(a2)).toBe(a);
    expect(t.openConnections()).toEqual([a2]);
    expect(r.events).toEqual(["connect:conn-1", "close:conn-1", "connect:conn-2"]);
  });

  it("requires listen first and rejects a second listen", () => {
    const t = new FakeTransport();
    expect(() => t.connect()).toThrow();
    t.listen(recorder().handler);
    expect(() => t.listen(recorder().handler)).toThrow();
  });

  it("keeps state per instance", () => {
    const x = new FakeTransport();
    const y = new FakeTransport();
    x.listen(recorder().handler);
    y.listen(recorder().handler);
    x.connect();
    expect(y.openConnections()).toEqual([]);
    expect(y.connect()).toBe("conn-1");
  });

  it("preserves send order for any message sequence", () => {
    fc.assert(
      fc.property(fc.array(fc.string()), (msgs) => {
        const t = new FakeTransport();
        t.listen(recorder().handler);
        const c = t.connect();
        for (const m of msgs) t.send(c, m);
        expect(t.sent(c)).toEqual(msgs);
      }),
    );
  });
});
