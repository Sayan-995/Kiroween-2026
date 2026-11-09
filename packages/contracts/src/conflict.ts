import type { ChangeLookup } from "./change.js";
import type { ConflictDetails } from "./context.js";
import type { ConflictRejection } from "./errors.js";
import type { Seq } from "./ids.js";

/**
 * Conflict resolution port (R9). Types only, no behavior.
 * Implemented by the conflict package and consumed by the engine, so neither depends
 * on the other.
 */

/** Everything a resolver needs to judge one action. */
export interface ConflictQuery {
  /** Paths the action declares it touches; empty when none are declared. */
  readonly paths: readonly string[];
  /** Sequence number the sender had seen when it built the action. */
  readonly baseSeq: Seq;
  /** Sequence number of the latest logged entry when the action is judged. */
  readonly headSeq: Seq;
  readonly changes: ChangeLookup;
}

/** The action may go on as is. */
export interface ProceedVerdict {
  readonly kind: "proceed";
}

/** The action may go on, and the rules receive the conflict details. */
export interface ProceedWithConflictVerdict {
  readonly kind: "proceedWithConflict";
  readonly conflict: ConflictDetails;
}

/** The action is applied on the latest state. */
export interface RebaseVerdict {
  readonly kind: "rebase";
  readonly record: { readonly policy: string; readonly appliedBaseSeq: Seq };
}

export type ConflictVerdict = ProceedVerdict | ProceedWithConflictVerdict | RebaseVerdict;

/** Error thrown by a resolver to reject an action; carries the rejection for the sender. */
export interface ConflictFailure extends Error {
  readonly rejection: ConflictRejection;
}

/** Chooses a policy by name and applies it to one action. */
export interface ConflictResolverPort {
  /**
   * Returns the verdict, or throws a `ConflictFailure` when the policy rejects.
   * `policy` is undefined when the action names none.
   */
  resolve(policy: string | undefined, query: ConflictQuery): ConflictVerdict;
}
