/**
 * Append-only log writer (R3). Appends chained entries through the `LogStore`
 * port, enforcing contiguous sequence numbers that start at 1. The first
 * entry chains to the header hash; later entries chain to the store head.
 * Existing entries are never read back, changed or removed.
 */
import type { HashAlgorithm, LogEntry, LogHeader, LogicalTime, LogStore, RoomId, Seq, SignedAction } from "@syncengine/contracts";
import { chainEntry } from "./entry.js";
import { hashHeader } from "./header.js";

export type LogWriteErrorCode = "DUPLICATE_SEQ" | "OUT_OF_ORDER_SEQ" | "INVALID_HEAD";

/** Defined append failure. `code` is stable; `expected` is the next valid seq. */
export class LogWriteError extends Error {
  readonly code: LogWriteErrorCode;
  readonly expected: Seq;
  readonly actual: Seq | undefined;
  constructor(code: LogWriteErrorCode, message: string, expected: Seq, actual?: Seq) {
    super(`log write: ${message}`);
    this.name = "LogWriteError";
    this.code = code;
    this.expected = expected;
    this.actual = actual;
  }
}

export interface LogWriterOptions {
  readonly store: LogStore;
  readonly room: RoomId;
  readonly header: LogHeader;
  readonly hashAlgorithm: HashAlgorithm;
}

/** Writer bound to one room of one store. Holds no state beyond its options. */
export class LogWriter {
  private readonly store: LogStore;
  private readonly room: RoomId;
  private readonly alg: HashAlgorithm;
  private readonly headerHash: string;

  constructor(options: LogWriterOptions) {
    this.store = options.store;
    this.room = options.room;
    this.alg = options.hashAlgorithm;
    this.headerHash = hashHeader(options.hashAlgorithm, options.header);
  }

  /**
   * Appends the next entry and returns it. When `seq` is given it must equal
   * the next sequence number: a value at or below the head is a duplicate,
   * a value above `head + 1` is out of order. Nothing is stored on failure.
   */
  async append(time: LogicalTime, signedAction: SignedAction, seq?: Seq): Promise<LogEntry> {
    const head = await this.store.head(this.room);
    const expected = head.seq + 1;
    if (seq !== undefined) {
      if (seq <= head.seq) {
        throw new LogWriteError("DUPLICATE_SEQ", `seq ${seq} already written (head ${head.seq})`, expected, seq);
      }
      if (seq !== expected) {
        throw new LogWriteError("OUT_OF_ORDER_SEQ", `seq ${seq} skips ahead (expected ${expected})`, expected, seq);
      }
    }
    let prevHash = this.headerHash;
    if (head.seq > 0) {
      if (head.hash === undefined) {
        throw new LogWriteError("INVALID_HEAD", `head at seq ${head.seq} has no hash`, expected);
      }
      prevHash = head.hash;
    }
    const entry = chainEntry(this.alg, prevHash, expected, time, signedAction);
    await this.store.append(this.room, entry);
    return entry;
  }
}
