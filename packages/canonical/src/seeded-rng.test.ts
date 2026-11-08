import type { HashAlgorithm } from "@syncengine/contracts";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createSha256 } from "./sha256.js";
import { createSeededRng, rngForEntry } from "./seeded-rng.js";

const sha = createSha256();
const take = (rng: { nextInt(n: number): number }, count: number, max: number): number[] =>
  Array.from({ length: count }, () => rng.nextInt(max));

/** Hash stub that returns a scripted 6-byte value per call, then repeats the last one. */
function scripted(values: readonly number[]): { alg: HashAlgorithm; calls: () => number } {
  let calls = 0;
  const alg: HashAlgorithm = {
    name: "scripted",
    digest() {
      let v = values[Math.min(calls++, values.length - 1)] ?? 0;
      const out = new Uint8Array(6);
      for (let i = 5; i >= 0; i--) {
        out[i] = v % 256;
        v = Math.floor(v / 256);
      }
      return out;
    },
  };
  return { alg, calls: () => calls };
}

describe("createSeededRng", () => {
  it("is deterministic per seed and independent per instance", () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 1, max: 1_000_000 }), (seed, max) => {
        expect(take(createSeededRng(sha, seed), 10, max)).toEqual(take(createSeededRng(sha, seed), 10, max));
      }),
    );
    expect(take(createSeededRng(sha, "a"), 10, 1e6)).not.toEqual(take(createSeededRng(sha, "b"), 10, 1e6));
  });

  it("stays within [0, max) for any valid max", () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 1, max: 2 ** 48 }), (seed, max) => {
        const n = createSeededRng(sha, seed).nextInt(max);
        expect(Number.isSafeInteger(n) && n >= 0 && n < max).toBe(true);
      }),
    );
  });

  it("rejects draws above the largest multiple of max instead of folding them", () => {
    // max 3 over a 2^48 range: the limit is 2^48 - 1, so only the value 2^48 - 1 is rejected.
    const top = 2 ** 48 - 1;
    const { alg, calls } = scripted([top, top, 7]);
    expect(createSeededRng(alg, "s").nextInt(3)).toBe(7 % 3);
    expect(calls()).toBe(3);
  });

  it("maps accepted draws with a plain remainder", () => {
    const { alg } = scripted([10]);
    expect(createSeededRng(alg, "s").nextInt(4)).toBe(2);
  });

  it("is roughly uniform", () => {
    const rng = createSeededRng(sha, "dist");
    const counts = new Array<number>(5).fill(0);
    for (let i = 0; i < 5000; i++) {
      const k = rng.nextInt(5);
      counts[k] = (counts[k] ?? 0) + 1;
    }
    expect(counts.reduce((a, b) => a + b, 0)).toBe(5000);
    expect(Math.min(...counts)).toBeGreaterThan(800);
  });

  it("validates maxExclusive", () => {
    const rng = createSeededRng(sha, "x");
    for (const bad of [0, -1, 1.5, Number.NaN, Infinity, 2 ** 48 + 1]) {
      expect(() => rng.nextInt(bad)).toThrow(RangeError);
    }
    expect(rng.nextInt(1)).toBe(0);
  });

  it("rejects a hash that returns too few bytes", () => {
    const short: HashAlgorithm = { name: "short", digest: () => new Uint8Array(3) };
    expect(() => createSeededRng(short, "x").nextInt(10)).toThrow(RangeError);
  });
});

describe("rngForEntry", () => {
  it("depends on room and seq", () => {
    const draw = (room: string, seq: number): number[] => take(rngForEntry(sha, room, seq), 8, 1e9);
    expect(draw("r", 1)).toEqual(draw("r", 1));
    expect(draw("r", 1)).not.toEqual(draw("r", 2));
    expect(draw("r", 1)).not.toEqual(draw("s", 1));
  });
});
