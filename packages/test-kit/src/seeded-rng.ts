import { createSeededRng, rngForEntry } from "@syncengine/canonical";
import type { CanonicalValue } from "@syncengine/canonical";
import type { HashAlgorithm, RoomId, SeededRng as SeededRngPort } from "@syncengine/contracts";

/**
 * Deterministic random source for tests, built on the shared `createSeededRng`.
 * `SeededRng.forEntry(alg, room, seq)` draws exactly what the server, replay and
 * verifier draw for that entry.
 */
export class SeededRng implements SeededRngPort {
  private readonly inner: SeededRngPort;

  constructor(
    private readonly hash: HashAlgorithm,
    private readonly seed: CanonicalValue,
  ) {
    this.inner = createSeededRng(hash, seed);
  }

  /** The generator the engine uses for the entry at `seq` in `room`. */
  static forEntry(hash: HashAlgorithm, room: RoomId, seq: number): SeededRngPort {
    return rngForEntry(hash, room, seq);
  }

  /** Integer in [0, maxExclusive), unbiased. */
  nextInt(maxExclusive: number): number {
    return this.inner.nextInt(maxExclusive);
  }

  /** Returns an independent generator whose stream depends only on this seed and `label`. */
  fork(label: string): SeededRng {
    return new SeededRng(this.hash, { seed: this.seed, label });
  }
}
