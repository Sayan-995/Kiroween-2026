import { canonicalize } from "@syncengine/canonical";
import type { HashAlgorithm, SeededRng as SeededRngPort } from "@syncengine/contracts";

/** Digest bytes consumed per draw. 6 bytes = 48 bits, within the safe integer range. */
const DRAW_BYTES = 6;
const DRAW_RANGE = 2 ** (8 * DRAW_BYTES);

function assertMax(maxExclusive: number): void {
  if (!Number.isSafeInteger(maxExclusive) || maxExclusive < 1) {
    throw new RangeError(`maxExclusive must be a positive safe integer, got ${String(maxExclusive)}`);
  }
}

/**
 * Deterministic random source for tests. Each draw hashes the seed and a counter
 * with the injected hash algorithm, so the stream is reproducible and the module
 * contains no generator of its own. Output is integers only, and each instance
 * holds its own counter.
 */
export class SeededRng implements SeededRngPort {
  private counter = 0;

  constructor(
    private readonly hash: HashAlgorithm,
    private readonly seed: string,
  ) {}

  /** Integer in [0, maxExclusive), using rejection sampling so results are unbiased. */
  nextInt(maxExclusive: number): number {
    assertMax(maxExclusive);
    if (maxExclusive === 1) {
      this.draw();
      return 0;
    }
    // Largest multiple of maxExclusive that fits in the draw range; larger draws are rejected.
    const limit = DRAW_RANGE - (DRAW_RANGE % maxExclusive);
    if (maxExclusive > DRAW_RANGE) {
      throw new RangeError(`maxExclusive must be at most ${DRAW_RANGE}, got ${maxExclusive}`);
    }
    for (;;) {
      const n = this.draw();
      if (n < limit) return n % maxExclusive;
    }
  }

  /** Returns an independent generator whose stream depends only on this seed and `label`. */
  fork(label: string): SeededRng {
    return new SeededRng(this.hash, `${this.seed}/${label}`);
  }

  private draw(): number {
    const digest = this.hash.digest(canonicalize({ seed: this.seed, counter: this.counter++ }));
    let n = 0;
    for (let i = 0; i < DRAW_BYTES; i++) n = n * 256 + (digest[i] ?? 0);
    return n;
  }
}
