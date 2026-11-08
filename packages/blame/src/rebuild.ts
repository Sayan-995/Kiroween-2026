import type {
  AppDefinition,
  Context,
  LogEntry,
  LogStore,
  Role,
  RoomId,
  SeededRng,
  Seq,
} from "@syncengine/contracts";
import { BlameIndex } from "./index-store.js";

/** Raised when the log stream has a gap or ends before the captured head. */
export class BlameRebuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlameRebuildError";
  }
}

export interface RebuildBlameOptions<S, A> {
  readonly app: AppDefinition<S, A>;
  readonly store: LogStore;
  readonly room: RoomId;
  /** Must match the random source used when each entry was first applied. */
  readonly rngFor: (seq: Seq) => SeededRng;
  /** Role recorded for the entry's actor; entries do not carry roles. Defaults to "". */
  readonly roleOf?: (entry: LogEntry) => Role;
  /** Called every `yieldEvery` entries so live writes can interleave. */
  readonly yieldControl?: () => Promise<void>;
  /** Entries between `yieldControl` calls. Defaults to 256. */
  readonly yieldEvery?: number;
}

/**
 * Builds a fresh blame index by streaming the room's log once and replaying each
 * entry through the app's `apply` to get its before/after state. The range is fixed to
 * the head at the start, so appends made during the rebuild neither extend it nor are
 * blocked by it; the caller feeds later entries to the returned index with `onApplied`.
 * Nothing is loaded in bulk: only the current state and one entry are held.
 */
export async function rebuildBlameIndex<S, A>(
  options: RebuildBlameOptions<S, A>,
): Promise<BlameIndex> {
  const { app, store, room, rngFor, roleOf, yieldControl } = options;
  const every = Math.max(1, options.yieldEvery ?? 256);
  const index = new BlameIndex();
  const head = await store.head(room);
  if (head.seq < 1) return index;

  let state: S = app.initialState({ rng: rngFor(0), time: 0 });
  let applied: Seq = 0;
  for await (const entry of store.read(room, 1, head.seq)) {
    if (entry.seq !== applied + 1) {
      throw new BlameRebuildError(`log gap: expected entry ${applied + 1}, found ${entry.seq}`);
    }
    const ctx: Context = {
      actor: entry.signedAction.action.actor,
      role: roleOf?.(entry) ?? "",
      seq: entry.seq,
      time: entry.time,
      rng: rngFor(entry.seq),
    };
    const before = state;
    state = app.apply(before, entry.signedAction.action as unknown as A, ctx);
    index.onApplied(entry, before, state);
    applied = entry.seq;
    if (yieldControl !== undefined && applied % every === 0) await yieldControl();
  }
  if (applied !== head.seq) {
    throw new BlameRebuildError(`log ended at ${applied} before head ${head.seq}`);
  }
  return index;
}
