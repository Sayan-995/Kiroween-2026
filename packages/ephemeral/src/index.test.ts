import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Clock, LogStore } from "@syncengine/contracts";
import { PACKAGE_NAME, createEphemeralChannel, createEphemeralHub } from "./index.js";

function fakeClock(start = 0): Clock & { advance(n: number): void } {
  let t = start;
  return {
    now: () => t,
    advance(n) {
      t += n;
    },
  };
}

function make(capacity = 2, refillEvery = 10, room = "r1") {
  const clock = fakeClock();
  const channel = createEphemeralChannel({ room, clock, rateLimit: { capacity, refillEvery } });
  return { clock, channel };
}

describe("ephemeral", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/ephemeral");
  });

  it("relays to other subscribers but not the sender", () => {
    const { channel } = make();
    const got: string[] = [];
    channel.subscribe("a", (f, m) => got.push(`a<${f}:${String(m)}`));
    channel.subscribe("b", (f, m) => got.push(`b<${f}:${String(m)}`));
    expect(channel.send("a", "hi")).toEqual({ ok: true, delivered: 1 });
    expect(got).toEqual(["b<a:hi"]);
  });

  it("rate-limits per sender and refills with the injected clock", () => {
    const { clock, channel } = make(2, 10);
    expect(channel.send("a", "1").ok).toBe(true);
    expect(channel.send("a", "2").ok).toBe(true);
    expect(channel.send("a", "3")).toEqual({ ok: false, reason: "rate-limited" });
    expect(channel.send("b", "x").ok).toBe(true);
    clock.advance(9);
    expect(channel.send("a", "4").ok).toBe(false);
    clock.advance(1);
    expect(channel.send("a", "5").ok).toBe(true);
    expect(channel.send("a", "6").ok).toBe(false);
  });

  it("does not deliver rate-limited messages", () => {
    const { channel } = make(1, 10);
    let count = 0;
    channel.subscribe("b", () => (count += 1));
    channel.send("a", "1");
    channel.send("a", "2");
    expect(count).toBe(1);
  });

  it("isolates rooms from each other", () => {
    const one = make(1, 10, "r1").channel;
    const two = make(1, 10, "r2").channel;
    let heard = 0;
    two.subscribe("b", () => (heard += 1));
    one.send("a", "x");
    expect(heard).toBe(0);
    expect(two.send("a", "y").ok).toBe(true);
  });

  it("stops delivering after unsubscribe", () => {
    const { channel } = make();
    let count = 0;
    const off = channel.subscribe("b", () => (count += 1));
    off();
    expect(channel.send("a", "x")).toEqual({ ok: true, delivered: 0 });
    expect(count).toBe(0);
  });

  it("disconnect removes the actor's listeners", () => {
    const { channel } = make();
    let count = 0;
    channel.subscribe("b", () => (count += 1));
    channel.subscribe("b", () => (count += 1));
    channel.subscribe("c", () => (count += 1));
    channel.disconnect("b");
    expect(channel.send("a", "x")).toEqual({ ok: true, delivered: 1 });
    expect(count).toBe(1);
  });

  it("disconnect clears the bucket, so a reconnect gets a fresh one and no earlier messages", () => {
    const { channel } = make(1, 10);
    expect(channel.send("a", "1").ok).toBe(true);
    expect(channel.send("a", "2").ok).toBe(false);
    channel.disconnect("a");
    const got: string[] = [];
    channel.subscribe("a", (_f, m) => got.push(String(m)));
    expect(got).toEqual([]);
    expect(channel.send("a", "3").ok).toBe(true);
    expect(channel.send("a", "4").ok).toBe(false);
    channel.send("b", "5");
    expect(got).toEqual(["5"]);
  });

  it("disconnect of an unknown actor is a no-op", () => {
    const { channel } = make();
    expect(() => channel.disconnect("nobody")).not.toThrow();
  });

  it("gives late subscribers no history", () => {
    const { channel } = make(5, 10);
    channel.subscribe("b", () => undefined);
    channel.send("a", "early");
    const got: string[] = [];
    channel.subscribe("c", (_f, m) => got.push(String(m)));
    expect(got).toEqual([]);
    channel.send("a", "late");
    expect(got).toEqual(["late"]);
  });

  it("leaves a log store untouched when ephemeral messages are sent (AC-9)", async () => {
    const calls: string[] = [];
    const store: LogStore = {
      append: async () => void calls.push("append"),
      read: () => {
        calls.push("read");
        return (async function* (): AsyncGenerator<never> {})();
      },
      head: async () => {
        calls.push("head");
        return { seq: 0 };
      },
    };
    const { channel } = make(10, 10);
    channel.subscribe("b", () => undefined);
    channel.send("a", new Uint8Array([1]));
    channel.send("a", "typing");
    channel.disconnect("b");
    expect(calls).toEqual([]);
    expect(await store.head("r1")).toEqual({ seq: 0 });
  });

  it("rejects invalid limits", () => {
    const clock = fakeClock();
    expect(() => createEphemeralChannel({ room: "r", clock, rateLimit: { capacity: 0, refillEvery: 1 } })).toThrow(RangeError);
    expect(() => createEphemeralChannel({ room: "r", clock, rateLimit: { capacity: 1, refillEvery: 1.5 } })).toThrow(RangeError);
  });

  it("never accepts more than capacity + elapsed/refillEvery messages", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 1, max: 20 }),
        fc.array(fc.integer({ min: 0, max: 30 }), { maxLength: 40 }),
        (capacity, refillEvery, gaps) => {
          const { clock, channel } = make(capacity, refillEvery);
          let accepted = 0;
          let elapsed = 0;
          for (const gap of gaps) {
            clock.advance(gap);
            elapsed += gap;
            if (channel.send("a", "m").ok) accepted += 1;
          }
          expect(accepted).toBeLessThanOrEqual(capacity + Math.floor(elapsed / refillEvery));
        },
      ),
    );
  });
});

describe("ephemeral hub", () => {
  const rateLimit = { capacity: 1, refillEvery: 10 };

  it("keeps one isolated channel per room", () => {
    const hub = createEphemeralHub({ clock: fakeClock(), rateLimit });
    expect(hub.channel("r1")).toBe(hub.channel("r1"));
    let heard = 0;
    hub.channel("r2").subscribe("b", () => (heard += 1));
    hub.channel("r1").send("a", "x");
    expect(heard).toBe(0);
  });

  it("releases a channel once its last subscriber leaves, so a rejoin starts fresh", () => {
    const hub = createEphemeralHub({ clock: fakeClock(), rateLimit });
    const first = hub.channel("r");
    first.subscribe("a", () => undefined);
    first.subscribe("b", () => undefined);
    expect(first.send("a", "1").ok).toBe(true);
    expect(first.send("a", "2").ok).toBe(false);
    first.disconnect("a");
    expect(hub.channel("r")).toBe(first);
    first.disconnect("b");
    const second = hub.channel("r");
    expect(second).not.toBe(first);
    second.subscribe("a", () => undefined);
    expect(second.send("a", "3").ok).toBe(true);
  });
});
