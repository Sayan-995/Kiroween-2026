import { hashCanonicalHex } from "@syncengine/canonical";
import type { CanonicalValue } from "@syncengine/canonical";
import type { Checkpoint, Seq } from "@syncengine/contracts";
import { hashHeader } from "@syncengine/log";
import type { StepFailure, VerifyContext, VerifyStep } from "./pipeline.js";
import type { ReplayStepOptions } from "./replay-step.js";

export type CheckpointStepOptions<S, A> = ReplayStepOptions<S, A>;

/**
 * Checks every checkpoint against the log: its entry hash must equal the hash of the entry at
 * its seq (seq 0 means the header hash) and its state hash must equal the hash of the canonical
 * state rebuilt by replaying up to that seq. Checkpoints must come in strictly ascending seq.
 * Entries and checkpoints are both streamed; state is held for one entry at a time.
 */
export class CheckpointStep<S, A> implements VerifyStep {
  readonly name = "checkpoint";
  private readonly options: CheckpointStepOptions<S, A>;

  constructor(options: CheckpointStepOptions<S, A>) {
    this.options = options;
  }

  async run(ctx: VerifyContext): Promise<StepFailure | undefined> {
    if (ctx.checkpoints === undefined) return undefined;
    const { app, rngFor, roleOf } = this.options;
    const checkpoints = toAsync(ctx.checkpoints());
    const cur = { next: await checkpoints.next() };
    let previous: Seq | undefined;

    const finished = (): boolean => cur.next.done === true;

    const check = (cp: Checkpoint, entryHash: string, state: S): StepFailure | undefined => {
      if (cp.entryHash !== entryHash) {
        return { failedAtSeq: cp.seq, reason: "checkpoint entryHash does not match the log" };
      }
      if (cp.stateHash !== hashCanonicalHex(ctx.hashAlgorithm, state as CanonicalValue)) {
        return { failedAtSeq: cp.seq, reason: "checkpoint stateHash does not match the replayed state" };
      }
      return undefined;
    };

    // Consumes every checkpoint at `seq`, verifying order and content.
    const drain = async (seq: Seq, entryHash: string, state: S): Promise<StepFailure | undefined> => {
      while (cur.next.done !== true && cur.next.value.seq <= seq) {
        const cp = cur.next.value;
        if (previous !== undefined && cp.seq <= previous) {
          return { failedAtSeq: cp.seq, reason: "checkpoints are not in ascending seq order" };
        }
        if (cp.seq < seq) return { failedAtSeq: cp.seq, reason: "checkpoint seq is not in the log" };
        const failure = check(cp, entryHash, state);
        if (failure !== undefined) return failure;
        previous = cp.seq;
        cur.next = await checkpoints.next();
      }
      return undefined;
    };

    let state: S;
    try {
      state = app.initialState({ rng: rngFor(0), time: 0 });
    } catch (error) {
      return { failedAtSeq: 1, reason: `initial state failed: ${describe(error)}` };
    }
    const genesis = await drain(0, hashHeader(ctx.hashAlgorithm, ctx.header), state);
    if (genesis !== undefined) return genesis;

    let applied: Seq = 0;
    if (finished()) return undefined;
    for await (const entry of ctx.entries()) {
      if (entry.seq !== applied + 1) {
        return { failedAtSeq: entry.seq, reason: `log gap: expected entry ${applied + 1}` };
      }
      try {
        state = app.apply(state, entry.signedAction.action as unknown as A, {
          actor: entry.signedAction.action.actor,
          role: roleOf?.(entry) ?? "",
          seq: entry.seq,
          time: entry.time,
          rng: rngFor(entry.seq),
        });
      } catch (error) {
        return { failedAtSeq: entry.seq, reason: `replay threw: ${describe(error)}` };
      }
      applied = entry.seq;
      const failure = await drain(applied, entry.hash, state);
      if (failure !== undefined) return failure;
      if (finished()) return undefined;
    }
    if (cur.next.done !== true) {
      return { failedAtSeq: cur.next.value.seq, reason: "checkpoint seq is beyond the end of the log" };
    }
    return undefined;
  }
}

async function* toAsync<T>(source: AsyncIterable<T> | Iterable<T>): AsyncGenerator<T, void, undefined> {
  for await (const item of source) yield item;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
