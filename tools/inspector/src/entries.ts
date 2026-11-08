import type { BlameIndex } from "@syncengine/blame";
import type { AppDefinition, LogEntry, LogHeader, Seq } from "@syncengine/contracts";
import type { Reconstructed } from "@syncengine/replay";
import { replayViews } from "./replay.js";
import type { ReplayOptions, ReplayViews } from "./replay.js";
import { InspectorError, entriesOf, openSource } from "./source.js";
import type { LogSource } from "./source.js";

/** One listed entry, flattened for display. */
export interface EntryRow {
  readonly seq: number;
  readonly time: number;
  readonly hash: string;
  readonly type: string;
  readonly actor: string;
  readonly actionId: string;
  /** The app's description of the action, or the action type when none is available. */
  readonly description: string;
}

/** Inclusive sequence range; either end may be omitted. */
export interface EntryRange {
  readonly from?: number;
  readonly to?: number;
}

export interface InspectedLog<S = unknown> {
  readonly header: LogHeader;
  /** State after `seq`; needs `replay` in the open options, else rejects `NO_APP`. */
  stateAt(seq: Seq): Promise<Reconstructed<S>>;
  /** Blame index rebuilt from the export; needs `replay`, else rejects `NO_APP`. */
  blame(): Promise<BlameIndex>;
  /** Streams rows with `from <= seq <= to`; stops reading once past `to`. */
  entries(range?: EntryRange): AsyncGenerator<EntryRow, void, undefined>;
  /** The last `count` rows, read in one pass holding at most `count` rows. */
  tail(count: number): Promise<EntryRow[]>;
}

export interface InspectOptions<S = unknown, A = unknown> {
  /** Supplies `describe`; without it (or when it throws) the action type is used. */
  readonly app?: Pick<AppDefinition<unknown, unknown>, "describe">;
  /** The application and random source needed to replay the log for state and blame views. */
  readonly replay?: ReplayOptions<S, A>;
}

function describeEntry(entry: LogEntry, app: InspectOptions["app"]): string {
  const action = entry.signedAction.action;
  if (app?.describe) {
    try {
      const text = app.describe(action);
      if (typeof text === "string" && text !== "") return text;
    } catch {
      // fall through to the type name
    }
  }
  return action.type;
}

function toRow(entry: LogEntry, app: InspectOptions["app"]): EntryRow {
  const { action } = entry.signedAction;
  return {
    seq: entry.seq,
    time: entry.time,
    hash: entry.hash,
    type: action.type,
    actor: action.actor,
    actionId: action.actionId,
    description: describeEntry(entry, app),
  };
}

function checkBound(name: string, value: number | undefined): void {
  if (value !== undefined && !(Number.isSafeInteger(value) && value >= 1)) {
    throw new InspectorError("BAD_RANGE", `${name} must be a positive safe integer`);
  }
}

function inspect<S, A>(header: LogHeader, source: LogSource, options: InspectOptions<S, A>): InspectedLog<S> {
  const views = options.replay ? replayViews<S, A>(source, options.replay) : undefined;
  const needViews = (): ReplayViews<S> => {
    if (!views) throw new InspectorError("NO_APP", "pass `replay` when opening the log to use state and blame views");
    return views;
  };

  async function* entries(range: EntryRange = {}): AsyncGenerator<EntryRow, void, undefined> {
    checkBound("from", range.from);
    checkBound("to", range.to);
    const from = range.from ?? 1;
    const to = range.to ?? Number.MAX_SAFE_INTEGER;
    if (from > to) throw new InspectorError("BAD_RANGE", "from must not exceed to");
    const imported = await source.open();
    try {
      for await (const entry of entriesOf(imported)) {
        if (entry.seq > to) return;
        if (entry.seq >= from) yield toRow(entry, options.app);
      }
    } finally {
      await imported.records.return(undefined);
    }
  }

  async function tail(count: number): Promise<EntryRow[]> {
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new InspectorError("BAD_RANGE", "count must be a non-negative safe integer");
    }
    if (count === 0) return [];
    const window: LogEntry[] = [];
    for await (const entry of entriesOf(await source.open())) {
      window.push(entry);
      if (window.length > count) window.shift();
    }
    return window.map((entry) => toRow(entry, options.app));
  }

  return {
    header,
    entries,
    tail,
    stateAt: async (seq) => needViews().stateAt(seq),
    blame: async () => needViews().blame(),
  };
}

/** Opens an exported log file (`.json` file form or newline-delimited) for inspection. */
export async function openLog<S = unknown, A = unknown>(
  path: string,
  options: InspectOptions<S, A> = {},
): Promise<InspectedLog<S>> {
  const { header, source } = await openSource(path);
  return inspect(header, source, options);
}
