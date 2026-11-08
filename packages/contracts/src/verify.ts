import type { Checkpoint, LogEntry, LogHeader } from "./log.js";
import type { Seq } from "./ids.js";
import type { HashAlgorithm } from "./runtime.js";

/** Produces a fresh checkpoint stream per call. */
export type CheckpointSource = () => AsyncIterable<Checkpoint> | Iterable<Checkpoint>;

/** Produces a fresh entry stream per call, so every step reads the log independently. */
export type EntrySource = () => AsyncIterable<LogEntry>;

/** Everything a verify step may read. Steps hold no state between runs. */
export interface VerifyContext {
  readonly header: LogHeader;
  readonly hashAlgorithm: HashAlgorithm;
  readonly entries: EntrySource;
  /** Checkpoints in ascending seq order, fresh per call; absent when the log has none to check. */
  readonly checkpoints?: CheckpointSource;
}

/** A failure reported by a single verify step. */
export interface StepFailure {
  readonly failedAtSeq: Seq;
  readonly reason: string;
}

/** One independent check over a log; modules contribute these. */
export interface VerifyStep {
  readonly name: string;
  /** Resolves to the first failure, or `undefined` when the step passes. */
  run(ctx: VerifyContext): Promise<StepFailure | undefined>;
}
