import { createSha256 } from "@syncengine/canonical";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SeededRng } from "./seeded-rng.js";

const hash = createSha256();
const take = (rng: SeededRng, n: number, max: number): number[] =>
  Array.from({ length: n }, () => rng.nextInt(max));

describe("SeededRng", () => {
  it("gives the same sequence for the same seed", () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 1, max: 1_000_000 }), (seed, max) => {
        expect(take(new SeededRng(hash, seed), 20, max)).toEqual(take(new SeededRng(hash, seed), 20, max));
      }),
    );
  });

  it("gives different sequences for different seeds", () => {
    expect(take(new SeededRng(hash, "a"), 20, 1_000_000)).not.toEqual(
      take(new SeededRng(hash, "b"), 20, 1_000_000),
    );
  });

  it("keeps state per instance", () => {
    const a = new SeededRng(hash, "s");
    const b = new SeededRng(hash, "s");
    take(a, 5, 100);
    expect(take(b, 5, 100)).toEqual(take(new SeededRng(hash, "s"), 5, 100));
  });

  it("returns integers within [0, max)", () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 1, max: 2 ** 48 }), (seed, max) => {
        const n = new SeededRng(hash, seed).nextInt(max);
        expect(Number.isSafeInteger(n)).toBe(true);
        expect(n).toBeGreaterThanOrEqual(0);
        expect(n).toBeLessThan(max);
      }),
    );
  });

  it("returns 0 for a range of one", () => {
    expect(new SeededRng(hash, "x").nextInt(1)).toBe(0);
  });

  it("rejects invalid ranges", () => {
    const rng = new SeededRng(hash, "x");
    for (const bad of [0, -1, 1.5, Number.NaN, 2 ** 48 + 1]) {
      expect(() => rng.nextInt(bad)).toThrow(RangeError);
    }
  });

  it("forks independent, reproducible streams", () => {
    const root = new SeededRng(hash, "root");
    expect(take(root.fork("a"), 10, 1000)).toEqual(take(new SeededRng(hash, "root").fork("a"), 10, 1000));
    expect(take(root.fork("a"), 10, 1000)).not.toEqual(take(root.fork("b"), 10, 1000));
  });
});
