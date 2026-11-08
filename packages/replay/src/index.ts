import type {
  AppDefinition,
  Context,
  LogEntry,
  LogStore,
  Role,
  RoomId,
  SeededRng,
  Seq,
  SnapshotStore,
} from "@syncengine/contracts";

export const PACKAGE_NAME = "@syncengine/replay";

export * from "./snapshot-policy.js";
export * from "./checkpoint-policy.js";

/** State rebuilt at a sequence number. */
export interface Reconstructed<S> {
  /** Sequence number of the last entry applied; 0 means the initial state. */
  readonly seq: Seq;
  readonly state: S;
}

/** Raised when the requested sequence is beyond the log or the log has a gap. */
export class ReplayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReplayError";
  }
}

export interface StateReconstructorOptions<S, A> {
  readonly app: AppDefinition<S, A>;
  readonly store: LogStore;
  /** Must match the random source used when the entry was first applied. */
  readonly rngFor: (seq: Seq) => SeededRng;
  /** Role recorded for the entry's actor; entries do not carry roles. Defaults to "". */
  readonly roleOf?: (entry: LogEntry) => Role;
  /** Optional snapshots; when present, replay starts from the nearest one at or below the target. */
  readonly snapshots?: SnapshotStore;
}

/**
 * Rebuilds room state by replaying the log. Entries are applied in order with the
 * application's `apply`; `validate` and conflict checks are never run, because every
 * entry in the log was already accepted.
 */
export class StateReconstructor<S, A> {
  private readonly options: StateReconstructorOptions<S, A>;

  constructor(options: StateReconstructorOptions<S, A>) {
    this.options = options;
  }

  /**
   * Returns the state after `seq`, replaying from the nearest snapshot at or below it
   * (or from entry 1 when there is none) through `seq` inclusive.
   */
  async at(room: RoomId, seq: Seq): Promise<Reconstructed<S>> {
    if (!Number.isSafeInteger(seq) || seq < 0) {
      throw new ReplayError(`invalid sequence ${String(seq)}`);
    }
    const { app, store, rngFor } = this.options;
    const head = await store.head(room);
    if (seq > head.seq) {
      throw new ReplayError(`sequence ${seq} is beyond the log head ${head.seq}`);
    }

    let state: S;
    let applied: Seq = 0;
    const snapshot = seq > 0 ? await this.options.snapshots?.nearest(room, seq) : undefined;
    // A snapshot beyond the target is ignored, whatever the store returned.
    if (snapshot !== undefined && snapshot.seq >= 1 && snapshot.seq <= seq) {
      state = snapshot.state as S;
      applied = snapshot.seq;
    } else {
      state = app.initialState({ rng: rngFor(0), time: 0 });
    }
    if (applied === seq) return { seq: applied, state };

    for await (const entry of store.read(room, applied + 1, seq)) {
      if (entry.seq !== applied + 1) {
        throw new ReplayError(`log gap: expected entry ${applied + 1}, found ${entry.seq}`);
      }
      state = app.apply(state, entry.signedAction.action as unknown as A, this.contextFor(entry));
      applied = entry.seq;
    }
    if (applied !== seq) {
      throw new ReplayError(`log ended at ${applied} before requested sequence ${seq}`);
    }
    return { seq: applied, state };
  }

  /** Replays the whole log up to its current head. */
  async latest(room: RoomId): Promise<Reconstructed<S>> {
    const head = await this.options.store.head(room);
    return this.at(room, head.seq);
  }

  private contextFor(entry: LogEntry): Context {
    const { roleOf, rngFor } = this.options;
    return {
      actor: entry.signedAction.action.actor,
      role: roleOf?.(entry) ?? "",
      seq: entry.seq,
      time: entry.time,
      rng: rngFor(entry.seq),
    };
  }
}
