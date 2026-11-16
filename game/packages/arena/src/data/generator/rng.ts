import { uniformInt } from "pure-rand/distribution/uniformInt";
import { xoroshiro128plus } from "pure-rand/generator/xoroshiro128plus";
import type { Seed } from "./types.js";

/**
 * Seeded random source for one generation attempt. Wraps `pure-rand` (xoroshiro128plus). Attempt `k`
 * starts from the same Seed and jumps the generator `k` times, so the attempt stream is a function of
 * the Seed and the attempt number only.
 */
export interface Rng {
  readonly seed: Seed;
  readonly attempt: number;
  /** Integer in [from, to], both included. */
  int(from: number, to: number): number;
  /** One item of a non-empty list. */
  pick<T>(items: readonly T[]): T;
  /** One chance in `den`, `num` of `den` times true. */
  chance(num: number, den: number): boolean;
  /** Copy of the list in a seeded order (Fisher-Yates). */
  shuffle<T>(items: readonly T[]): T[];
}

export function createRng(seed: Seed, attempt = 0): Rng {
  if (!Number.isInteger(attempt) || attempt < 0) {
    throw new RangeError(`attempt must be a non-negative integer, got ${attempt}`);
  }
  const gen = xoroshiro128plus(seed);
  for (let i = 0; i < attempt; i += 1) gen.jump();

  const int = (from: number, to: number): number => uniformInt(gen, from, to);
  return {
    seed,
    attempt,
    int,
    pick<T>(items: readonly T[]): T {
      if (items.length === 0) throw new RangeError("cannot pick from an empty list");
      return items[int(0, items.length - 1)] as T;
    },
    chance(num: number, den: number): boolean {
      return int(0, den - 1) < num;
    },
    shuffle<T>(items: readonly T[]): T[] {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i -= 1) {
        const j = int(0, i);
        const a = out[i] as T;
        out[i] = out[j] as T;
        out[j] = a;
      }
      return out;
    },
  };
}
