import type { ActorId, LogicalTime, Role, Seq } from "./ids.js";

/**
 * Seeded random number source (Dependency Injection of randomness).
 * The seed is derived from log data so replay yields identical values.
 */
export interface SeededRng {
  /** Integer in [0, maxExclusive). `maxExclusive` is a positive safe integer. */
  nextInt(maxExclusive: number): number;
}

/** Details of a conflict observed for the action being processed. */
export interface ConflictDetails {
  /** Sequence number of the entry that won over the action's base. */
  readonly winningSeq: Seq;
  /** State paths touched by both the action and the winning entry. */
  readonly paths: readonly string[];
}

/** Logical inputs available to `initialState`. */
export interface InitContext {
  readonly rng: SeededRng;
  readonly time: LogicalTime;
}

/** Logical inputs available to `validate` and `apply`. */
export interface Context {
  readonly actor: ActorId;
  readonly role: Role;
  /** Sequence number the action will take if accepted. */
  readonly seq: Seq;
  readonly time: LogicalTime;
  readonly rng: SeededRng;
  /** Present only when a custom conflict policy let the action proceed. */
  readonly conflict?: ConflictDetails;
}
