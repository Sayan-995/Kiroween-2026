import type {
  Accepted,
  AppDefinition,
  Clock,
  Context,
  LogEntry,
  LogStore,
  MiddlewareContext,
  Outcome,
  RoomId,
  SeededRng,
  SignedAction,
} from "@syncengine/contracts";
import type { LogWriter } from "@syncengine/log";
import { checkConflict, type ConflictStageOptions } from "./conflict-stage.js";
import { validateAndApply } from "./validate-apply.js";

/** Accepted outcome that also carries the state produced by the appended entry. */
export interface Appended<S> extends Accepted {
  readonly state: S;
}

/** The part of the log writer the engine needs. */
export type EntryWriter = Pick<LogWriter, "append">;

export interface AppendStepOptions {
  readonly writer: EntryWriter;
  /** Source of the logical time recorded in each entry. */
  readonly clock: Clock;
}

/**
 * Writes an already validated action to the log. This is the only place the engine
 * appends. If the write throws, the error propagates and no result is produced, so
 * callers never see a state for an entry that is not in the log.
 */
export class AppendStep {
  private readonly writer: EntryWriter;
  private readonly clock: Clock;

  constructor(options: AppendStepOptions) {
    this.writer = options.writer;
    this.clock = options.clock;
  }

  async append<S>(signed: SignedAction, state: S): Promise<Appended<S>> {
    const entry: LogEntry = await this.writer.append(this.clock.now(), signed);
    return { ok: true, entry, state };
  }
}

export interface RoomCommitOptions<S, A> {
  readonly room: RoomId;
  readonly app: AppDefinition<S, A>;
  readonly store: LogStore;
  readonly append: AppendStep;
  /** State the room starts from (the result of replaying its log). */
  readonly initial: S;
  /** Builds the rule-visible random source for the entry at `seq`. */
  readonly rngFor: (seq: number) => SeededRng;
  /**
   * Called synchronously once an entry is appended and the state has advanced, with the
   * state before and after it, so read models stay in step with the room.
   */
  readonly onCommitted?: (entry: LogEntry, before: S, after: S) => void;
  /**
   * Conflict stage, run before the rules. When absent every action goes straight to
   * validation.
   */
  readonly conflict?: ConflictStageOptions;
}

/**
 * Terminal stage of a room's pipeline. It runs the rules, appends on success and only
 * then advances the room state. A rejection returns before any write, and a failed
 * write leaves the state where it was.
 */
export class RoomCommit<S, A> {
  private current: S;
  private readonly options: RoomCommitOptions<S, A>;

  constructor(options: RoomCommitOptions<S, A>) {
    this.options = options;
    this.current = options.initial;
  }

  get state(): S {
    return this.current;
  }

  /** Terminal for the middleware chain. */
  readonly run = async (signed: SignedAction, mctx: MiddlewareContext): Promise<Outcome> => {
    const { app, store, room, append, rngFor } = this.options;
    const seq = (await store.head(room)).seq + 1;
    const ctx: Context = {
      actor: mctx.actor,
      role: mctx.role,
      seq,
      time: mctx.time,
      rng: rngFor(seq),
    };
    let ruleCtx = ctx;
    if (this.options.conflict !== undefined) {
      const verdict = checkConflict(this.options.conflict, app, signed, seq - 1);
      if (!verdict.ok) return verdict;
      if (verdict.conflict !== undefined) ruleCtx = { ...ctx, conflict: verdict.conflict };
    }
    const result = validateAndApply(app, this.current, signed.action as unknown as A, ruleCtx);
    if (!result.ok) return result;

    const appended = await append.append(signed, result.state);
    const before = this.current;
    this.current = appended.state;
    this.options.onCommitted?.(appended.entry, before, this.current);
    return appended;
  };
}
