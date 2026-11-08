import type { HashAlgorithm, RoomId, SeededRng } from "@syncengine/contracts";
import { canonicalize } from "./jcs.js";
import type { CanonicalValue } from "./jcs.js";

/** Digest bytes consumed per draw. 6 bytes = 48 bits, within the safe integer range. */
const DRAW_BYTES = 6;
const DRAW_RANGE = 2 ** (8 * DRAW_BYTES);

/**
 * Deterministic random source for a canonical seed value. Draw `i` hashes the
 * canonical form of `{ seed, counter: i }`; `nextInt` reads 6 digest bytes as a
 * 48-bit integer and rejects draws above the largest multiple of `maxExclusive`,
 * so results are unbiased. Each rejected draw advances the counter, so the stream
 * stays fully determined by the seed. Each call returns an independent generator.
 */
export function createSeededRng(alg: HashAlgorithm, seed: CanonicalValue): SeededRng {
  let counter = 0;
  const draw = (): number => {
    const digest = alg.digest(canonicalize({ seed, counter: counter++ }));
    if (digest.length < DRAW_BYTES) {
      throw new RangeError(`hash algorithm ${alg.name} returned fewer than ${DRAW_BYTES} bytes`);
    }
    let n = 0;
    for (let i = 0; i < DRAW_BYTES; i++) n = n * 256 + (digest[i] ?? 0);
    return n;
  };
  return {
    nextInt(maxExclusive: number): number {
      if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1) {
        throw new RangeError(`maxExclusive must be a positive safe integer, got ${String(maxExclusive)}`);
      }
      if (maxExclusive > DRAW_RANGE) {
        throw new RangeError(`maxExclusive must be at most ${DRAW_RANGE}, got ${maxExclusive}`);
      }
      const limit = DRAW_RANGE - (DRAW_RANGE % maxExclusive);
      for (;;) {
        const n = draw();
        if (n < limit) return n % maxExclusive;
      }
    },
  };
}

/**
 * The random source for the entry at `seq` in `room` (seq 0 seeds the initial state).
 * Server, replay, verifier, clients and tests all call this so they draw identically.
 */
export function rngForEntry(alg: HashAlgorithm, room: RoomId, seq: number): SeededRng {
  return createSeededRng(alg, { room, seq });
}
