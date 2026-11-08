/**
 * SQLite-backed `LogStore` (R16). The database handle or file path is injected;
 * nothing is shared at module level. Rows are keyed by (room, seq), which keeps
 * rooms isolated, and reads page through the primary key so large logs stream.
 */
import Database from "better-sqlite3";
import type { Head, LogEntry, LogStore, RoomId, Seq } from "@syncengine/contracts";

import {
  SqliteCheckpointStore,
  SqliteReceiptStore,
  SqliteSnapshotStore,
} from "./aux-stores.js";

export const PACKAGE_NAME = "@syncengine/persistence-sqlite";

/** Version of the table layout created by this adapter. */
export const SQLITE_SCHEMA_VERSION = 1;

const DEFAULT_PAGE_SIZE = 256;

export type SqliteLogStoreErrorCode = "NON_CONTIGUOUS_SEQ";

/** Typed append failure. `expected` is the only seq the store would accept. */
export class SqliteLogStoreError extends Error {
  readonly code: SqliteLogStoreErrorCode;
  readonly room: RoomId;
  readonly expected: Seq;
  readonly actual: Seq;
  constructor(code: SqliteLogStoreErrorCode, room: RoomId, expected: Seq, actual: Seq) {
    super(`log store: room ${room} expected seq ${expected}, got ${actual}`);
    this.name = "SqliteLogStoreError";
    this.code = code;
    this.room = room;
    this.expected = expected;
    this.actual = actual;
  }
}

export interface SqliteLogStoreOptions {
  /** An open database handle, or a file path (`:memory:` for a private in-memory database). */
  readonly database: Database.Database | string;
  /** Rows fetched per read page. */
  readonly pageSize?: number;
}

interface HeadRow {
  readonly seq: number;
  readonly hash: string;
}

interface EntryRow {
  readonly seq: number;
  readonly entry: string;
}

export class SqliteLogStore implements LogStore {
  private readonly db: Database.Database;
  private readonly ownsDatabase: boolean;
  private readonly pageSize: number;
  private readonly insert: Database.Statement;
  private readonly selectHead: Database.Statement;
  private readonly selectPage: Database.Statement;
  private readonly appendTx: (room: RoomId, entry: LogEntry) => void;

  constructor(options: SqliteLogStoreOptions) {
    const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
    if (!Number.isInteger(pageSize) || pageSize < 1) throw new RangeError("pageSize must be a positive integer");
    this.pageSize = pageSize;
    this.ownsDatabase = typeof options.database === "string";
    this.db = typeof options.database === "string" ? new Database(options.database) : options.database;
    this.db.exec(
      `CREATE TABLE IF NOT EXISTS log_entries (
         room  TEXT    NOT NULL,
         seq   INTEGER NOT NULL,
         hash  TEXT    NOT NULL,
         entry TEXT    NOT NULL,
         PRIMARY KEY (room, seq)
       ) WITHOUT ROWID`,
    );
    this.insert = this.db.prepare("INSERT INTO log_entries (room, seq, hash, entry) VALUES (?, ?, ?, ?)");
    this.selectHead = this.db.prepare("SELECT seq, hash FROM log_entries WHERE room = ? ORDER BY seq DESC LIMIT 1");
    this.selectPage = this.db.prepare(
      "SELECT seq, entry FROM log_entries WHERE room = ? AND seq >= ? AND seq <= ? ORDER BY seq ASC LIMIT ?",
    );
    // The head check and the insert share one transaction, so a failed check stores nothing.
    this.appendTx = this.db.transaction((room: RoomId, entry: LogEntry) => {
      const head = this.selectHead.get(room) as HeadRow | undefined;
      const expected = (head?.seq ?? 0) + 1;
      if (entry.seq !== expected) throw new SqliteLogStoreError("NON_CONTIGUOUS_SEQ", room, expected, entry.seq);
      this.insert.run(room, entry.seq, entry.hash, JSON.stringify(entry));
    });
  }

  append(room: RoomId, entry: LogEntry): Promise<void> {
    try {
      this.appendTx(room, entry);
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error);
    }
  }

  async *read(room: RoomId, from: Seq, to: Seq): AsyncGenerator<LogEntry, void, undefined> {
    let next = Math.max(from, 1);
    while (next <= to) {
      const rows = this.selectPage.all(room, next, to, this.pageSize) as EntryRow[];
      for (const row of rows) yield JSON.parse(row.entry) as LogEntry;
      const last = rows[rows.length - 1];
      if (last === undefined || rows.length < this.pageSize) return;
      next = last.seq + 1;
    }
  }

  head(room: RoomId): Promise<Head> {
    try {
      const row = this.selectHead.get(room) as HeadRow | undefined;
      return Promise.resolve(row === undefined ? { seq: 0 } : { seq: row.seq, hash: row.hash });
    } catch (error) {
      return Promise.reject(error);
    }
  }

  /** Closes the database when this store opened it from a path; injected handles stay open. */
  close(): void {
    if (this.ownsDatabase && this.db.open) this.db.close();
  }
}

/** Creates a `LogStore` over an injected database handle or file path. */
export function createSqliteLogStore(options: SqliteLogStoreOptions): SqliteLogStore {
  return new SqliteLogStore(options);
}

export * from "./aux-stores.js";

/** All four stores over one database, so a room's data lives in a single file. */
export interface SqliteStores {
  readonly log: SqliteLogStore;
  readonly snapshots: SqliteSnapshotStore;
  readonly receipts: SqliteReceiptStore;
  readonly checkpoints: SqliteCheckpointStore;
  /** Closes the database when it was opened from a path; injected handles stay open. */
  close(): void;
}

/** Creates every SQLite store over one injected handle, or over one file opened here. */
export function createSqliteStores(options: SqliteLogStoreOptions): SqliteStores {
  const owned = typeof options.database === "string";
  const database = typeof options.database === "string" ? new Database(options.database) : options.database;
  const shared = { database, ...(options.pageSize === undefined ? {} : { pageSize: options.pageSize }) };
  const log = new SqliteLogStore(shared);
  const snapshots = new SqliteSnapshotStore(shared);
  const receipts = new SqliteReceiptStore(shared);
  const checkpoints = new SqliteCheckpointStore(shared);
  return {
    log,
    snapshots,
    receipts,
    checkpoints,
    close: () => {
      if (owned && database.open) database.close();
    },
  };
}
