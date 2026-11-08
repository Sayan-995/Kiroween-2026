import type { AppDefinition, Context, LogEntry, Role, SeededRng, Seq } from "@syncengine/contracts";
import type { StepFailure, VerifyContext, VerifyStep } from "./pipeline.js";

export interface ReplayStepOptions<S, A> {
  readonly app: AppDefinition<S, A>;
  /** Must match the random source used when each entry was first applied (seq 0 seeds the initial state). */
  readonly rngFor: (seq: Seq) => SeededRng;
  /** Role recorded for the entry's actor; entries do not carry roles. Defaults to "". */
  readonly roleOf?: (entry: LogEntry) => Role;
}

/**
 * Replays the stream from genesis. An accepted entry must still pass `validate` against the
 * state before it and `apply` without throwing; the first entry that does not is reported.
 * State is held for one entry at a time and the stream is never buffered.
 */
export class ReplayStep<S, A> implements VerifyStep {
  readonly name = "replay";
  private readonly options: ReplayStepOptions<S, A>;

  constructor(options: ReplayStepOptions<S, A>) {
    this.options = options;
  }

  async run(ctx: VerifyContext): Promise<StepFailure | undefined> {
    const { app, rngFor, roleOf } = this.options;
    let state: S;
    try {
      state = app.initialState({ rng: rngFor(0), time: 0 });
    } catch (error) {
      return { failedAtSeq: 1, reason: `initial state failed: ${describe(error)}` };
    }
    let applied: Seq = 0;
    for await (const entry of ctx.entries()) {
      if (entry.seq !== applied + 1) {
        return { failedAtSeq: entry.seq, reason: `log gap: expected entry ${applied + 1}` };
      }
      const action = entry.signedAction.action as unknown as A;
      try {
        const context: Context = {
          actor: entry.signedAction.action.actor,
          role: roleOf?.(entry) ?? "",
          seq: entry.seq,
          time: entry.time,
          rng: rngFor(entry.seq),
        };
        const verdict = app.validate(state, action, context);
        if (!verdict.ok) {
          return { failedAtSeq: entry.seq, reason: `logged action is invalid: ${verdict.message}` };
        }
        state = app.apply(state, action, { ...context, rng: rngFor(entry.seq) });
      } catch (error) {
        return { failedAtSeq: entry.seq, reason: `replay threw: ${describe(error)}` };
      }
      applied = entry.seq;
    }
    return undefined;
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
