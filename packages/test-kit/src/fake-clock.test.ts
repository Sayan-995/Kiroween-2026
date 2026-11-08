import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { FakeClock } from "./fake-clock.js";

describe("FakeClock", () => {
  it("starts at 0 by default and at a given start", () => {
    expect(new FakeClock().now()).toBe(0);
    expect(new FakeClock(42).now()).toBe(42);
  });

  it("does not move on its own", () => {
    const clock = new FakeClock(5);
    expect(clock.now()).toBe(clock.now());
  });

  it("advances and sets forward", () => {
    const clock = new FakeClock();
    expect(clock.advance(10)).toBe(10);
    expect(clock.set(25)).toBe(25);
    expect(clock.now()).toBe(25);
    expect(clock.set(25)).toBe(25);
  });

  it("rejects invalid input and backwards moves", () => {
    const clock = new FakeClock(10);
    expect(() => new FakeClock(-1)).toThrow(RangeError);
    expect(() => clock.advance(-1)).toThrow(RangeError);
    expect(() => clock.advance(1.5)).toThrow(RangeError);
    expect(() => clock.advance(Number.MAX_SAFE_INTEGER)).toThrow(RangeError);
    expect(() => clock.set(9)).toThrow(RangeError);
    expect(clock.now()).toBe(10);
  });

  it("keeps state per instance", () => {
    const a = new FakeClock();
    const b = new FakeClock();
    a.advance(7);
    expect(b.now()).toBe(0);
  });

  it("now equals start plus the sum of advances", () => {
    fc.assert(
      fc.property(
        fc.nat(1000),
        fc.array(fc.nat(1000), { maxLength: 20 }),
        (start, deltas) => {
          const clock = new FakeClock(start);
          for (const d of deltas) clock.advance(d);
          expect(clock.now()).toBe(start + deltas.reduce((s, d) => s + d, 0));
        },
      ),
    );
  });
});
