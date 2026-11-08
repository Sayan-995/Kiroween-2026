import type {
  Accepted,
  LogStore,
  Middleware,
  MiddlewareContext,
  Next,
  Outcome,
  RoomId,
  SignedAction,
} from "@syncengine/contracts";

export interface DedupeOptions {
  /** Log the recent window is rebuilt from. */
  readonly log: LogStore;
  /** Most recent accepted actions remembered per room. */
  readonly windowSize?: number;
  /** Upper bound on rooms with a live window; least recently used are dropped first. */
  readonly maxRooms?: number;
}

interface RoomWindow {
  /** Accepted outcomes by key; insertion order is age, oldest first. */
  readonly accepted: Map<string, Accepted>;
  /** Actions currently being processed, so concurrent resends share one result. */
  readonly inflight: Map<string, Promise<Outcome>>;
  /** Resolves once the window has been seeded from the log tail. */
  ready: Promise<void> | undefined;
}

const DEFAULT_WINDOW = 1_000;
const DEFAULT_MAX_ROOMS = 1_000;

function positiveInt(name: string, value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive safe integer`);
  }
  return value;
}

/** Action IDs are scoped to the acting identity so one actor cannot shadow another's. */
function keyOf(env: SignedAction): string {
  return `${env.action.actor}\u0000${env.action.actionId}`;
}

/**
 * Applies a resent action once. The first accepted outcome is remembered in a bounded
 * per-room window, seeded lazily from the tail of the log so it survives restarts and
 * room eviction. A duplicate of an accepted action returns the original outcome
 * without reaching the rest of the pipeline.
 *
 * Rejected outcomes are never stored (rejected actions are never logged), so a resend
 * of a rejected action is evaluated again and may be accepted if conditions changed.
 * Duplicates older than the window are not detected here; the conflict check on
 * `baseSeq` still guards them.
 *
 * Within one room the mailbox serializes calls; the in-flight table also makes
 * concurrent resends safe if the middleware is driven without it. State is held per
 * instance, keyed by room.
 */
export class Dedupe implements Middleware {
  private readonly log: LogStore;
  private readonly windowSize: number;
  private readonly maxRooms: number;
  /** Map iteration order tracks recency: a touched room is re-inserted last. */
  private readonly rooms = new Map<RoomId, RoomWindow>();

  constructor(options: DedupeOptions) {
    this.log = options.log;
    this.windowSize = positiveInt("windowSize", options.windowSize ?? DEFAULT_WINDOW);
    this.maxRooms = positiveInt("maxRooms", options.maxRooms ?? DEFAULT_MAX_ROOMS);
  }

  async handle(env: SignedAction, ctx: MiddlewareContext, next: Next): Promise<Outcome> {
    const state = this.roomWindow(ctx.room);
    state.ready ??= this.seed(ctx.room, state);
    try {
      await state.ready;
    } catch (error) {
      state.ready = undefined; // let the next call retry seeding
      throw error;
    }

    const key = keyOf(env);
    const known = state.accepted.get(key);
    if (known !== undefined) return known;
    const pending = state.inflight.get(key);
    if (pending !== undefined) return pending;

    const run = next();
    state.inflight.set(key, run);
    try {
      const outcome = await run;
      if (outcome.ok) this.remember(state, key, outcome);
      return outcome;
    } finally {
      state.inflight.delete(key);
    }
  }

  private roomWindow(room: RoomId): RoomWindow {
    let state = this.rooms.get(room);
    if (state === undefined) {
      state = { accepted: new Map(), inflight: new Map(), ready: undefined };
      while (this.rooms.size >= this.maxRooms) {
        const oldest = this.rooms.keys().next().value as RoomId;
        this.rooms.delete(oldest);
      }
    } else {
      this.rooms.delete(room);
    }
    this.rooms.set(room, state);
    return state;
  }

  private remember(state: RoomWindow, key: string, outcome: Accepted): void {
    state.accepted.delete(key);
    state.accepted.set(key, outcome);
    while (state.accepted.size > this.windowSize) {
      const oldest = state.accepted.keys().next().value as string;
      state.accepted.delete(oldest);
    }
  }

  /** Streams the last `windowSize` entries of the log into the window. */
  private async seed(room: RoomId, state: RoomWindow): Promise<void> {
    const head = await this.log.head(room);
    if (head.seq < 1) return;
    const from = Math.max(1, head.seq - this.windowSize + 1);
    for await (const entry of this.log.read(room, from, head.seq)) {
      const key = keyOf(entry.signedAction);
      if (!state.accepted.has(key)) this.remember(state, key, { ok: true, entry });
    }
  }
}
