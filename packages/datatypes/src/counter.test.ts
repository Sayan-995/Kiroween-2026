import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { counter, CounterError } from "./index.js";

const delta = fc.oneof(
  fc.integer({ min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER }),
  fc.bigInt({ min: -(10n ** 30n), max: 10n ** 30n }).map(String),
);

describe("counter.add", () => {
  it("adds small integers and returns a decimal string", () => {
    expect(counter.add("5", 3)).toBe("8");
    expect(counter.add(counter.zero, -4)).toBe("-4");
    expect(counter.add("0", "0")).toBe("0");
  });

  it("stays exact beyond the safe-integer range", () => {
    expect(counter.add(Number.MAX_SAFE_INTEGER, 1)).toBe("9007199254740992");
    expect(counter.add("9007199254740993", 1)).toBe("9007199254740994");
    expect(counter.add("-9007199254740993", "9007199254740993")).toBe("0");
  });

  it("rejects floats, unsafe numbers and malformed strings", () => {
    for (const bad of [1.5, 2 ** 53, Number.NaN, Infinity, "", "01", "-0", "1.0", "1e3", " 1"]) {
      expect(() => counter.add("0", bad)).toThrow(CounterError);
    }
    expect(() => counter.add("x", 1)).toThrow(CounterError);
  });

  it("normalizes inputs", () => {
    expect(counter.normalize(-0)).toBe("0");
    expect(counter.normalize("12")).toBe("12");
  });

  it("is commutative: any order of concurrent deltas gives the same total", () => {
    fc.assert(
      fc.property(fc.array(delta, { maxLength: 30 }), fc.nat(), (deltas, shift) => {
        const fold = (xs: readonly (number | string)[]) => xs.reduce<string>((acc, d) => counter.add(acc, d), "0");
        const k = deltas.length === 0 ? 0 : shift % deltas.length;
        const rotated = [...deltas.slice(k), ...deltas.slice(0, k)];
        expect(fold(rotated)).toBe(fold(deltas));
        expect(fold([...deltas].reverse())).toBe(fold(deltas));
      }),
    );
  });

  it("is commutative and associative for pairs and triples", () => {
    fc.assert(
      fc.property(delta, delta, delta, (a, b, c) => {
        expect(counter.add(a, b)).toBe(counter.add(b, a));
        expect(counter.add(counter.add(a, b), c)).toBe(counter.add(a, counter.add(b, c)));
      }),
    );
  });
});
