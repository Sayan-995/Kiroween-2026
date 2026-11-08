import type { Checkpoint, LogEntry } from "./log.js";
import type { LogicalTime, RoomId, Seq } from "./ids.js";

/**
 * Storage ports (R1, R12, CC-1). Types only, no behavior.
 *
 * The engine, replay and verify packages depend on these
 * interfaces; in-memory and SQLite adapters implement them, so backends can be
 * swapped without engine changes. Every operation is keyed by `RoomId`, which keeps
 * rooms isolated and lets a store be sharded by room later. Stores are injected,
 * never module-level singletons.
 */

/** Chain head of a room's log. */
export interface Head {
  /** Sequence number of the last entry; 0 when the log is empty. */
  readonly seq: Seq;
  /** Hash of the last entry; absent when the log is empty. */
  readonly hash?: string;
}

/**
 * Append-only entry store. The log is the source of truth; everything else is
 * derived and rebuildable.
 */
export interface LogStore {
  /**
   * Appends `entry` to the room's log. Entries must be contiguous: an adapter
   * rejects an entry whose `seq` is not `head.seq + 1`. Rejected actions are
   * never appended.
   */
  append(room: RoomId, entry: LogEntry): Promise<void>;
  /**
   * Streams entries with `from <= seq <= to` (both inclusive) in ascending `seq`
   * order. Implementations must stream (page) rather than load the whole range.
   */
  read(room: RoomId, from: Seq, to: Seq): AsyncIterable<LogEntry>;
  /** Returns the current chain head of the room. */
  head(room: RoomId): Promise<Head>;
}

/** Derived state captured at a sequence number. Rebuildable from the log. */
export interface Snapshot {
  /** Sequence number of the last entry reflected in `state`. */
  readonly seq: Seq;
  /** JSON-compatible application state; large numbers are decimal strings. */
  readonly state: unknown;
  /** Hash of `state` (canonical encoding), as in a checkpoint's `stateHash`. */
  readonly stateHash: string;
  /** Logical time at which the snapshot was taken. */
  readonly time: LogicalTime;
}

/** Store of derived snapshots used to bound replay cost. */
export interface SnapshotStore {
  /** Stores a snapshot for the room, replacing any with the same `seq`. */
  put(room: RoomId, snapshot: Snapshot): Promise<void>;
  /**
   * Returns the snapshot with the greatest `seq <= seq`, or `undefined` when none
   * exists (callers then replay from genesis).
   */
  nearest(room: RoomId, seq: Seq): Promise<Snapshot | undefined>;
}

/** Store of the checkpoints a server wrote, which verification checks against the log. */
export interface CheckpointStore {
  /** Stores a checkpoint for the room, replacing any with the same `seq`. */
  put(room: RoomId, checkpoint: Checkpoint): Promise<void>;
  /** Returns the checkpoint with the greatest `seq`, or `undefined` when none exists. */
  latest(room: RoomId): Promise<Checkpoint | undefined>;
  /** Streams the room's checkpoints in ascending `seq` order. */
  list(room: RoomId): AsyncIterable<Checkpoint>;
}

/** Proof from an anchor service that a digest existed at a point in time. */
export interface Receipt {
  /** Sequence number of the entry or checkpoint whose digest was anchored. */
  readonly seq: Seq;
  /** The anchored digest. */
  readonly digest: string;
  /** Name of the anchor adapter that issued the receipt. */
  readonly anchor: string;
  /** Adapter-defined proof, JSON-compatible. */
  readonly proof: unknown;
}

/** Store of anchor receipts. */
export interface ReceiptStore {
  /** Stores a receipt for the room. */
  put(room: RoomId, receipt: Receipt): Promise<void>;
  /** Lists the room's receipts in ascending `seq` order. */
  list(room: RoomId): Promise<readonly Receipt[]>;
}
