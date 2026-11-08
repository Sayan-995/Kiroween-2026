/**
 * In-memory `LogStore` (R3). Each instance owns its own per-room arrays, so
 * rooms are isolated and nothing is shared between instances. Intended for
 * tests, tools and small deployments; durable adapters implement the same port.
 */
import type { Head, LogEntry, LogStore, RoomId, Seq } from "@syncengine/contracts";

export type LogStoreErrorCode = "NON_CONTIGUOUS_SEQ";

/** Typed append failure. `expected` is the only seq the store would accept. */
export class LogStoreError extends Error {
  readonly code: LogStoreErrorCode;
  readonly room: RoomId;
  readonly expected: Seq;
  readonly actual: Seq;
  constructor(code: LogStoreErrorCode, room: RoomId, expected: Seq, actual: Seq) {
    super(`log store: room ${room} expected seq ${expected}, got ${actual}`);
    this.name = "LogStoreError";
    this.code = code;
    this.room = room;
    this.expected = expected;
    this.actual = actual;
  }
}

export class MemoryLogStore implements LogStore {
  /** Entries of a room, where index `i` holds seq `i + 1`. */
  private readonly rooms = new Map<RoomId, LogEntry[]>();

  append(room: RoomId, entry: LogEntry): Promise<void> {
    const entries = this.rooms.get(room) ?? [];
    const expected = entries.length + 1;
    if (entry.seq !== expected) {
      return Promise.reject(new LogStoreError("NON_CONTIGUOUS_SEQ", room, expected, entry.seq));
    }
    entries.push(entry);
    this.rooms.set(room, entries);
    return Promise.resolve();
  }

  async *read(room: RoomId, from: Seq, to: Seq): AsyncGenerator<LogEntry, void, undefined> {
    const entries = this.rooms.get(room);
    if (entries === undefined) return;
    const first = Math.max(from, 1);
    // Bound by the length seen at each step, so entries are never skipped or repeated.
    for (let seq = first; seq <= to && seq <= entries.length; seq++) {
      const entry = entries[seq - 1];
      if (entry !== undefined) yield entry;
    }
  }

  head(room: RoomId): Promise<Head> {
    const entries = this.rooms.get(room);
    const last = entries?.[entries.length - 1];
    return Promise.resolve(last === undefined ? { seq: 0 } : { seq: last.seq, hash: last.hash });
  }
}

/** Creates an empty, independent in-memory log store. */
export function createMemoryLogStore(): LogStore {
  return new MemoryLogStore();
}
