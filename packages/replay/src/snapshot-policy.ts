import type { Seq } from "@syncengine/contracts";

/** What a policy knows about a room when it is asked to decide. */
export interface SnapshotPolicyInput {
  /** Sequence number of the latest applied entry; 0 when the log is empty. */
  readonly seq: Seq;
  /** Sequence number of the newest snapshot already written; 0 when there is none. */
  readonly lastSnapshotSeq: Seq;
}

/**
 * Decides when a snapshot should be written. Implementations are pure: the answer
 * depends only on the input, so the same history always yields the same snapshots.
 */
export interface SnapshotPolicy {
  /** Called after an entry has been applied. */
  afterEntry(input: SnapshotPolicyInput): boolean;
  /** Called when the room is closing. */
  onClose(input: SnapshotPolicyInput): boolean;
}

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer, got ${String(value)}`);
  }
}

/** Snapshots once at least `n` entries have been applied since the last snapshot. */
export function everyNEntries(n: number): SnapshotPolicy {
  assertPositiveInteger("n", n);
  return {
    afterEntry: ({ seq, lastSnapshotSeq }) => seq - lastSnapshotSeq >= n,
    onClose: () => false,
  };
}

/** Snapshots on room close when entries exist that no snapshot covers. */
export function onClose(): SnapshotPolicy {
  return {
    afterEntry: () => false,
    onClose: ({ seq, lastSnapshotSeq }) => seq > lastSnapshotSeq,
  };
}

/** Snapshots when any of the given policies would. */
export function anyOf(...policies: readonly SnapshotPolicy[]): SnapshotPolicy {
  return {
    afterEntry: (input) => policies.some((p) => p.afterEntry(input)),
    onClose: (input) => policies.some((p) => p.onClose(input)),
  };
}

/** Never snapshots. */
export function never(): SnapshotPolicy {
  return { afterEntry: () => false, onClose: () => false };
}
