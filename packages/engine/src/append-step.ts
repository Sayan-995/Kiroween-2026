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
    const result = validateAndApply(app, this.current, signed.action as unknown as A, ctx);
    if (!result.ok) return result;

    const appended = await append.append(signed, result.state);
    this.current = appended.state;
    return appended;
  };
}
