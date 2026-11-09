/**
 * Streaming log reader (R3, R12). Reads entries through the `LogStore` port as
 * async iterables, one entry at a time, so a log of any size is never held in
 * memory by the reader. Bound to one room of one injected store; no shared state.
 */
import type { LogEntry, LogStore, RoomId, Seq } from "@syncengine/contracts";

function assertSeq(name: string, value: Seq): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`log read: ${name} must be a non-negative safe integer, got ${String(value)}`);
  }
}

export interface LogReaderOptions {
  readonly store: LogStore;
  readonly room: RoomId;
}

export class LogReader {
  private readonly store: LogStore;
  private readonly room: RoomId;

  constructor(options: LogReaderOptions) {
    this.store = options.store;
    this.room = options.room;
  }

  /**
   * Streams entries with `from <= seq <= to` (inclusive) in ascending order.
   * An empty range (`from > to`) yields nothing and does not touch the store.
   * Invalid bounds throw `RangeError` when iteration starts.
   */
  async *range(from: Seq, to: Seq): AsyncGenerator<LogEntry, void, undefined> {
    assertSeq("from", from);
    assertSeq("to", to);
    if (from > to) return;
    yield* this.store.read(this.room, from, to);
  }

  /**
   * Streams entries from `from` up to the head observed when iteration starts.
   * Entries appended after that point are not included.
   */
  async *fromSeq(from: Seq): AsyncGenerator<LogEntry, void, undefined> {
    assertSeq("from", from);
    const head = await this.store.head(this.room);
    yield* this.range(from, head.seq);
  }

  /** Streams the whole log, from seq 1 to the current head. */
  all(): AsyncGenerator<LogEntry, void, undefined> {
    return this.fromSeq(1);
  }

  /** Reads one entry by sequence number, or `undefined` when absent. */
  async get(seq: Seq): Promise<LogEntry | undefined> {
    for await (const entry of this.range(seq, seq)) return entry;
    return undefined;
  }
}
