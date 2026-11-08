import type { Checkpoint, HashAlgorithm, LogEntry, LogHeader, Seq } from "@syncengine/contracts";

/** Produces a fresh checkpoint stream per call. */
export type CheckpointSource = () => AsyncIterable<Checkpoint> | Iterable<Checkpoint>;

/** Produces a fresh entry stream per call, so every step reads the log independently. */
export type EntrySource = () => AsyncIterable<LogEntry>;

/** Everything a step may read. Steps hold no state between runs. */
export interface VerifyContext {
  readonly header: LogHeader;
  readonly hashAlgorithm: HashAlgorithm;
  readonly entries: EntrySource;
  /** Checkpoints in ascending seq order, fresh per call; absent when the log has none to check. */
  readonly checkpoints?: CheckpointSource;
}

/** A failure reported by a single step. */
export interface StepFailure {
  readonly failedAtSeq: Seq;
  readonly reason: string;
}

export interface VerifyStep {
  readonly name: string;
  /** Resolves to the first failure, or `undefined` when the step passes. */
  run(ctx: VerifyContext): Promise<StepFailure | undefined>;
}

export type VerifyResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly failedAtSeq: Seq; readonly step: string; readonly reason: string };

/** Runs steps in order and stops at the first failure. */
export class VerifyPipeline {
  private readonly steps: readonly VerifyStep[];

  constructor(steps: readonly VerifyStep[] = []) {
    this.steps = [...steps];
  }

  /** Returns a new pipeline with `step` appended. */
  add(step: VerifyStep): VerifyPipeline {
    return new VerifyPipeline([...this.steps, step]);
  }

  async run(ctx: VerifyContext): Promise<VerifyResult> {
    for (const step of this.steps) {
      const failure = await step.run(ctx);
      if (failure !== undefined) {
        return { ok: false, failedAtSeq: failure.failedAtSeq, step: step.name, reason: failure.reason };
      }
    }
    return { ok: true };
  }
}
