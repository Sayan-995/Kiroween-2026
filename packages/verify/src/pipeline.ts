import type { Seq, VerifyContext, VerifyStep } from "@syncengine/contracts";

// The step types live in contracts so modules can contribute steps without importing verify.
export type { CheckpointSource, EntrySource, StepFailure, VerifyContext, VerifyStep } from "@syncengine/contracts";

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
