import { rebuildBlameIndex } from "@syncengine/blame";
import type { BlameIndex } from "@syncengine/blame";
import type {
  AppDefinition,
  Head,
  LogEntry,
  LogStore,
  Role,
  SeededRng,
  Seq,
} from "@syncengine/contracts";
import { StateReconstructor } from "@syncengine/replay";
import type { Reconstructed } from "@syncengine/replay";
import { InspectorError, entriesOf } from "./source.js";
import type { LogSource } from "./source.js";

const ROOM = "inspected";

/** What replaying an exported log needs from the caller. */
export interface ReplayOptions<S, A> {
  readonly app: AppDefinition<S, A>;
  /** Must match the random source used when each entry was first applied. */
  readonly rngFor: (seq: Seq) => SeededRng;
  readonly roleOf?: (entry: LogEntry) => Role;
}

/** State and blame views over one exported log. */
export interface ReplayViews<S> {
  /** State after `seq` (0 is the initial state), streamed from the export. */
  stateAt(seq: Seq): Promise<Reconstructed<S>>;
  /** Blame index rebuilt from the export once, then reused; query it at any seq. */
  blame(): Promise<BlameIndex>;
}

/** Read-only store over an exported log; each read streams a fresh import. */
function exportedStore(source: LogSource): LogStore {
  return {
    append: () => Promise.reject(new InspectorError("LOG_UNREADABLE", "an exported log is read-only")),
    async *read(_room, from, to) {
      const imported = await source.open();
      try {
        for await (const entry of entriesOf(imported)) {
          if (entry.seq > to) return;
          if (entry.seq >= from) yield entry;
        }
      } finally {
        await imported.records.return(undefined);
      }
    },
    async head(): Promise<Head> {
      let last: LogEntry | undefined;
      for await (const entry of entriesOf(await source.open())) last = entry;
      return last ? { seq: last.seq, hash: last.hash } : { seq: 0 };
    },
  };
}

export function replayViews<S, A>(source: LogSource, options: ReplayOptions<S, A>): ReplayViews<S> {
  const store = exportedStore(source);
  const { app, rngFor, roleOf } = options;
  const reconstructor = new StateReconstructor<S, A>({ app, store, rngFor, ...(roleOf ? { roleOf } : {}) });
  let blame: Promise<BlameIndex> | undefined;
  return {
    stateAt: (seq) => reconstructor.at(ROOM, seq),
    blame() {
      blame ??= rebuildBlameIndex<S, A>({ app, store, room: ROOM, rngFor, ...(roleOf ? { roleOf } : {}) });
      // A failed rebuild is not cached, so a later call retries.
      blame.catch(() => {
        blame = undefined;
      });
      return blame;
    },
  };
}
