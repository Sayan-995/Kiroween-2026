import type { ActorId, Seq } from "./ids.js";

/** One recorded change to a state path. */
export interface ChangeRecord {
  readonly seq: Seq;
  readonly actionId: string;
  readonly actor: ActorId;
}

/** A path changed within a queried range, with its latest qualifying change. */
export interface PathChangeRecord {
  readonly path: string;
  readonly change: ChangeRecord;
}

/**
 * Read-only port that answers "who last changed this path, and when?" (R8).
 * Paths are JSON-Pointer style strings. Implemented by the blame package and consumed
 * by the engine and conflict resolution, so neither depends on a concrete sibling.
 * `at` limits the answer to entries with seq <= `at`.
 */
export interface ChangeLookup {
  lastChange(path: string, at?: Seq): ChangeRecord | undefined;
  history(path: string, at?: Seq): ChangeRecord[];
  /** Of `paths`, those changed by entries after `since`, sorted by path. */
  changedSince(paths: Iterable<string>, since: Seq, at?: Seq): PathChangeRecord[];
}
