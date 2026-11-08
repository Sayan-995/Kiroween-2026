import type { RoomId, Seq } from "./ids.js";

/** Application state rebuilt at a sequence number (R7). `state` is JSON-compatible data. */
export interface StateAtResult {
  /** Sequence number of the last entry applied; 0 means the initial state. */
  readonly seq: Seq;
  readonly state: unknown;
}

/**
 * Read-only port that answers "what was the state of `room` after `seq`?".
 * Implemented by the replay package; consumed by the transport session so it
 * never depends on a concrete sibling. Rejects when `seq` is invalid or beyond the log.
 */
export interface StateAtPort {
  at(room: RoomId, seq: Seq): Promise<StateAtResult>;
}
