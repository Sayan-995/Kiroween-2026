import type { ActorId, LogEntry, Seq } from "@syncengine/contracts";
import { diffPaths } from "./diff.js";

/** One recorded change to a path. */
export interface BlameChange {
  readonly seq: Seq;
  readonly actionId: string;
  readonly actor: ActorId;
}

/** A path changed within a queried range, with its latest qualifying change. */
export interface PathChange {
  readonly path: string;
  readonly change: BlameChange;
}

/** Number of leading changes with seq <= `at` (binary search over a seq-ordered list). */
function countUpTo(list: readonly BlameChange[], at: Seq): number {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((list[mid] as BlameChange).seq <= at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Blame read model (R8.2). Maps each path to an append-only list of changes ordered by
 * seq. Each instance owns its own state, so rooms never share an index.
 */
export class BlameIndex {
  private readonly byPath = new Map<string, BlameChange[]>();
  private lastSeq: Seq = -1;

  /** Highest sequence number applied so far, or -1 when empty. */
  get appliedSeq(): Seq {
    return this.lastSeq;
  }

  /** Records the paths that differ between `before` and `after` against this entry. */
  onApplied(entry: LogEntry, before: unknown, after: unknown): void {
    if (entry.seq <= this.lastSeq) {
      throw new RangeError(`entry seq ${entry.seq} is not after applied seq ${this.lastSeq}`);
    }
    const { action } = entry.signedAction;
    const change: BlameChange = { seq: entry.seq, actionId: action.actionId, actor: action.actor };
    for (const path of diffPaths(before, after)) {
      const list = this.byPath.get(path);
      if (list === undefined) this.byPath.set(path, [change]);
      else list.push(change);
    }
    this.lastSeq = entry.seq;
  }

  /** Most recent change to `path` at or before `at` (default: latest), if any. */
  lastChange(path: string, at?: Seq): BlameChange | undefined {
    const list = this.byPath.get(path);
    if (list === undefined) return undefined;
    if (at === undefined) return list[list.length - 1];
    const n = countUpTo(list, at);
    return n === 0 ? undefined : list[n - 1];
  }

  /** Ordered changes to `path` up to and including `at` (default: latest), as a copy. */
  history(path: string, at?: Seq): BlameChange[] {
    const list = this.byPath.get(path);
    if (list === undefined) return [];
    if (at === undefined) return list.slice();
    return list.slice(0, countUpTo(list, at));
  }

  /**
   * Of `paths`, those changed by entries with seq > `since` (and <= `at` when given),
   * each with its latest qualifying change. Sorted by path; duplicates collapse.
   */
  changedSince(paths: Iterable<string>, since: Seq, at?: Seq): PathChange[] {
    const out: PathChange[] = [];
    for (const path of new Set(paths)) {
      const change = this.lastChange(path, at);
      // The latest change up to `at` qualifies iff it is after `since`.
      if (change !== undefined && change.seq > since) out.push({ path, change });
    }
    return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }
}
