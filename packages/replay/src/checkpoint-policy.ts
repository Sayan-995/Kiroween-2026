import type { Checkpoint, Seq } from "@syncengine/contracts";

/** What a policy knows about a room when it is asked to decide. */
export interface CheckpointPolicyInput {
  /** Sequence number of the latest applied entry; 0 when the log is empty. */
  readonly seq: Seq;
  /** Newest checkpoint already written, or undefined when there is none. */
  readonly lastCheckpoint: Checkpoint | undefined;
}

/**
 * Decides when a checkpoint should be written. Implementations are pure: the answer
 * depends only on the input, so the same history always yields the same checkpoints.
 * This only decides; building the checkpoint is done elsewhere.
 */
export interface CheckpointPolicy {
  /** Called after an entry has been applied. */
  afterEntry(input: CheckpointPolicyInput): boolean;
  /** Called when the room is closing. */
  onClose(input: CheckpointPolicyInput): boolean;
}

function coveredSeq(input: CheckpointPolicyInput): Seq {
  return input.lastCheckpoint?.seq ?? 0;
}

/** Checkpoints once at least `n` entries have been applied since the last checkpoint. */
export function checkpointEveryNEntries(n: number): CheckpointPolicy {
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new RangeError(`n must be a positive integer, got ${String(n)}`);
  }
  return {
    afterEntry: (input) => input.seq - coveredSeq(input) >= n,
    onClose: () => false,
  };
}

/** Checkpoints on room close when entries exist that no checkpoint covers. */
export function checkpointOnClose(): CheckpointPolicy {
  return {
    afterEntry: () => false,
    onClose: (input) => input.seq > coveredSeq(input),
  };
}

/** Checkpoints when any of the given policies would. */
export function anyCheckpointPolicy(...policies: readonly CheckpointPolicy[]): CheckpointPolicy {
  return {
    afterEntry: (input) => policies.some((p) => p.afterEntry(input)),
    onClose: (input) => policies.some((p) => p.onClose(input)),
  };
}

/** Never checkpoints. */
export function neverCheckpoint(): CheckpointPolicy {
  return { afterEntry: () => false, onClose: () => false };
}
