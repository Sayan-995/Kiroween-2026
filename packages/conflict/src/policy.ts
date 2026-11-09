import type { ConflictDetails, ConflictRejection, Seq } from "@syncengine/contracts";

/** A path changed after some base sequence, with the entry that changed it. */
export interface ObservedChange {
  readonly path: string;
  readonly change: { readonly seq: Seq };
}

/**
 * Narrow read port onto the blame index. Returns, for each given path that changed
 * after `since`, its latest change. Structural, so any blame implementation fits.
 */
export interface ChangeLookup {
  changedSince(paths: Iterable<string>, since: Seq): readonly ObservedChange[];
}

/** Everything a policy needs to judge one action. */
export interface ConflictInput {
  /** Paths the action declares it touches; empty when none are declared. */
  readonly paths: readonly string[];
  /** Sequence number the sender had seen when it built the action. */
  readonly baseSeq: Seq;
  /** Sequence number of the latest logged entry in the room when the action is judged. */
  readonly headSeq: Seq;
  readonly changes: ChangeLookup;
}

/** The action may be applied as is. */
export interface ProceedDecision {
  readonly kind: "proceed";
}

/** The action must be returned to its sender and not logged. */
export interface RejectDecision {
  readonly kind: "reject";
  readonly rejection: ConflictRejection;
}

/** The action may be applied, and validate receives the conflict details. */
export interface ProceedWithConflictDecision {
  readonly kind: "proceedWithConflict";
  readonly conflict: ConflictDetails;
}

/** What the entry records so replay can apply a rebased action identically. */
export interface RebaseRecord {
  readonly policy: "rebase";
  /** Sequence number of the state the action was actually applied on. */
  readonly appliedBaseSeq: Seq;
}

/** The action is applied to the latest state; the record is stored in its entry. */
export interface RebaseDecision {
  readonly kind: "rebase";
  readonly record: RebaseRecord;
}

export type ConflictDecision =
  | ProceedDecision
  | RejectDecision
  | ProceedWithConflictDecision
  | RebaseDecision;

/** A named way of deciding what happens when an action races with newer entries. */
export interface ConflictPolicy {
  readonly name: string;
  evaluate(input: ConflictInput): ConflictDecision;
}
