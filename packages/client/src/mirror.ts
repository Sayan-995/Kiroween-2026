import type { AppDefinition, Context, LogEntry, Role, SeededRng, Seq } from "@syncengine/contracts";
import type { ProtocolMessage } from "@syncengine/transport";

export interface MirrorOptions<S, A> {
  readonly roomId: string;
  readonly app: AppDefinition<S, A>;
  /** Same seeded source the server uses for the entry at `seq` (seq 0 seeds the initial state). */
  readonly rngFor: (seq: number) => SeededRng;
  /** Role the server resolved for an actor. Default: `"member"`. */
  readonly roleFor?: (actor: string) => Role;
  /** Called when an entry skips ahead of `lastSeq + 1`; the host re-requests catch-up from `lastSeq`. */
  readonly onGap?: (lastSeq: Seq) => void;
}

export interface Mirror<S> {
  readonly state: S;
  readonly lastSeq: Seq;
  /** Feeds a server message; returns true when it was an entry or catch-up for this room. */
  handleMessage(msg: ProtocolMessage): boolean;
  /**
   * Observes state after each applied entry, with the entry and the state before it, so read models (such as blame)
   * can be derived locally. Returns an unsubscribe function.
   */
  onChange(listener: ChangeListener<S>): () => void;
}

export type ChangeListener<S> = (state: S, seq: Seq, entry: LogEntry, before: S) => void;

/** Local read model: applies logged entries strictly in order using the application's `apply`. */
export function createMirror<S, A>(options: MirrorOptions<S, A>): Mirror<S> {
  const { app, rngFor } = options;
  const listeners = new Set<ChangeListener<S>>();
  let state = app.initialState({ rng: rngFor(0), time: 0 });
  let lastSeq: Seq = 0;
  let resyncing = false;

  /** Applies `entry` when it is the next one; false when a gap stops the batch. */
  const applyEntry = (entry: LogEntry): boolean => {
    if (entry.seq <= lastSeq) return true;
    if (entry.seq !== lastSeq + 1) {
      if (!resyncing) {
        resyncing = true;
        options.onGap?.(lastSeq);
      }
      return false;
    }
    const { action } = entry.signedAction;
    const ctx: Context = {
      actor: action.actor,
      role: options.roleFor?.(action.actor) ?? "member",
      seq: entry.seq,
      time: entry.time,
      rng: rngFor(entry.seq),
    };
    const before = state;
    state = app.apply(state, action as unknown as A, ctx);
    lastSeq = entry.seq;
    for (const l of [...listeners]) l(state, lastSeq, entry, before);
    return true;
  };

  return {
    get state() {
      return state;
    },
    get lastSeq() {
      return lastSeq;
    },
    handleMessage(msg) {
      if ((msg.type !== "entry" && msg.type !== "catch-up") || msg.roomId !== options.roomId) return false;
      if (msg.type === "entry") {
        if (!resyncing) applyEntry(msg.entry);
        return true;
      }
      if (msg.entries.length > 0 && resyncing && msg.entries[0]!.seq <= lastSeq + 1) resyncing = false;
      for (const entry of msg.entries) if (!applyEntry(entry)) break;
      if (msg.done) resyncing = false;
      return true;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
