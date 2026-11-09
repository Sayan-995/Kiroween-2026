import type { Action, LifecycleHook, LogEntry, Module, RoomId } from "@syncengine/contracts";

export const PACKAGE_NAME = "@syncengine/summary";

/** The part of an `AppDefinition` the summary needs. */
export interface Describer {
  describe?(action: never): string;
}

/** Human-readable summary of one log entry. */
export interface EntrySummary {
  readonly seq: number;
  readonly time: number;
  readonly actor: string;
  readonly type: string;
  readonly text: string;
}

/** Digest of a stretch of a room's history. */
export interface RangeDigest {
  readonly count: number;
  /** Seq of the first and last entry seen; 0 when the range is empty. */
  readonly fromSeq: number;
  readonly toSeq: number;
  /** Entry counts per actor, sorted by actor. */
  readonly byActor: ReadonlyArray<readonly [string, number]>;
  /** Entry counts per action type, sorted by type. */
  readonly byType: ReadonlyArray<readonly [string, number]>;
  /** Summaries of the first `maxLines` entries. */
  readonly lines: readonly EntrySummary[];
  /** True when more entries existed than `maxLines`. */
  readonly truncated: boolean;
}

export interface DigestOptions {
  /** Maximum entry summaries kept in the digest (default 100). Counts always cover the whole range. */
  readonly maxLines?: number;
}

const fallback = (action: Action): string => `${action.type} by ${action.actor}`;

/** Summarizes one entry with the app's `describe`, or the action type and actor without it. */
export function summarizeEntry(app: Describer, entry: LogEntry): EntrySummary {
  const { action } = entry.signedAction;
  let text: string | undefined;
  try {
    const described = (app.describe as ((a: Action) => unknown) | undefined)?.(action);
    if (typeof described === "string" && described.length > 0) text = described;
  } catch {
    // A faulty describe must not break summaries; use the fallback.
  }
  return { seq: entry.seq, time: entry.time, actor: action.actor, type: action.type, text: text ?? fallback(action) };
}

const sortedCounts = (counts: Map<string, number>): Array<readonly [string, number]> =>
  [...counts].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** Streams `entries` once and builds a digest. Memory is bounded by `maxLines` and distinct keys. */
export async function summarizeRange(
  app: Describer,
  entries: AsyncIterable<LogEntry> | Iterable<LogEntry>,
  options: DigestOptions = {},
): Promise<RangeDigest> {
  const maxLines = Math.max(0, options.maxLines ?? 100);
  const byActor = new Map<string, number>();
  const byType = new Map<string, number>();
  const lines: EntrySummary[] = [];
  let count = 0;
  let fromSeq = 0;
  let toSeq = 0;
  for await (const entry of entries) {
    const { action } = entry.signedAction;
    if (count === 0) fromSeq = entry.seq;
    toSeq = entry.seq;
    count++;
    byActor.set(action.actor, (byActor.get(action.actor) ?? 0) + 1);
    byType.set(action.type, (byType.get(action.type) ?? 0) + 1);
    if (lines.length < maxLines) lines.push(summarizeEntry(app, entry));
  }
  return { count, fromSeq, toSeq, byActor: sortedCounts(byActor), byType: sortedCounts(byType), lines, truncated: count > lines.length };
}

/** Reads a room range from a LogStore-like port and digests it. */
export function summarizeRoom(
  app: Describer,
  store: { read(room: RoomId, from: number, to: number): AsyncIterable<LogEntry> },
  room: RoomId,
  from: number,
  to: number,
  options?: DigestOptions,
): Promise<RangeDigest> {
  return summarizeRange(app, store.read(room, from, to), options);
}

/** Renders a digest as plain text, one line per summarized entry. */
export function renderDigest(digest: RangeDigest): string {
  if (digest.count === 0) return "no entries";
  const head = `${digest.count} entries (seq ${digest.fromSeq}-${digest.toSeq})`;
  const body = digest.lines.map((l) => `#${l.seq} ${l.text}`);
  if (digest.truncated) body.push(`... ${digest.count - digest.lines.length} more`);
  return [head, ...body].join("\n");
}

/**
 * Module whose lifecycle hook hands each committed entry's summary to `sink`.
 * It keeps no state; the log stays the only source of truth.
 */
export function createSummaryModule(
  app: Describer,
  sink: (room: RoomId, summary: EntrySummary) => void | Promise<void>,
): Module {
  const hook: LifecycleHook = {
    onEntry: (room, entry) => sink(room, summarizeEntry(app, entry)),
  };
  return { name: "summary", install: (host) => void host.hook(hook) };
}
