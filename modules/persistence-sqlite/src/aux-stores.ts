/**
 * SQLite-backed `SnapshotStore`, `ReceiptStore` and `CheckpointStore` (R16). Each store
 * takes an injected database handle or file path, keys every row by room, and keeps no
 * module-level state. Values are stored as JSON text, so reads return fresh copies.
 */
import Database from "better-sqlite3";
import type {
  Checkpoint,
  CheckpointStore,
  Receipt,
  ReceiptStore,
  RoomId,
  Seq,
  Snapshot,
  SnapshotStore,
} from "@syncengine/contracts";

export interface SqliteAuxStoreOptions {
  /** An open database handle, or a file path (`:memory:` for a private in-memory database). */
  readonly database: Database.Database | string;
}

export interface SqliteCheckpointStoreOptions extends SqliteAuxStoreOptions {
  /** Rows fetched per read page. */
  readonly pageSize?: number;
}

interface JsonRow {
  readonly body: string;
}

interface Opened {
  readonly db: Database.Database;
  readonly owns: boolean;
}

function open(database: Database.Database | string, ddl: string): Opened {
  const owns = typeof database === "string";
  const db = typeof database === "string" ? new Database(database) : database;
  db.exec(ddl);
  return { db, owns };
}

export class SqliteSnapshotStore implements SnapshotStore {
  private readonly opened: Opened;
  private readonly upsert: Database.Statement;
  private readonly selectNearest: Database.Statement;

  constructor(options: SqliteAuxStoreOptions) {
    this.opened = open(
      options.database,
      `CREATE TABLE IF NOT EXISTS snapshots (
         room TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL,
         PRIMARY KEY (room, seq)
       ) WITHOUT ROWID`,
    );
    this.upsert = this.opened.db.prepare("INSERT OR REPLACE INTO snapshots (room, seq, body) VALUES (?, ?, ?)");
    this.selectNearest = this.opened.db.prepare(
      "SELECT body FROM snapshots WHERE room = ? AND seq <= ? ORDER BY seq DESC LIMIT 1",
    );
  }

  put(room: RoomId, snapshot: Snapshot): Promise<void> {
    return attempt(() => void this.upsert.run(room, snapshot.seq, JSON.stringify(snapshot)));
  }

  nearest(room: RoomId, seq: Seq): Promise<Snapshot | undefined> {
    return attempt(() => {
      const row = this.selectNearest.get(room, seq) as JsonRow | undefined;
      return row === undefined ? undefined : (JSON.parse(row.body) as Snapshot);
    });
  }

  close(): void {
    if (this.opened.owns && this.opened.db.open) this.opened.db.close();
  }
}

export class SqliteReceiptStore implements ReceiptStore {
  private readonly opened: Opened;
  private readonly insert: Database.Statement;
  private readonly selectAll: Database.Statement;

  constructor(options: SqliteAuxStoreOptions) {
    this.opened = open(
      options.database,
      `CREATE TABLE IF NOT EXISTS receipts (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         room TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL
       );
       CREATE INDEX IF NOT EXISTS receipts_by_room_seq ON receipts (room, seq, id)`,
    );
    this.insert = this.opened.db.prepare("INSERT INTO receipts (room, seq, body) VALUES (?, ?, ?)");
    // Several receipts may share a seq; the autoincrement id keeps arrival order.
    this.selectAll = this.opened.db.prepare("SELECT body FROM receipts WHERE room = ? ORDER BY seq ASC, id ASC");
  }

  put(room: RoomId, receipt: Receipt): Promise<void> {
    // `proof` is JSON by contract; an undefined proof is stored as null.
    return attempt(() => void this.insert.run(room, receipt.seq, JSON.stringify({ ...receipt, proof: receipt.proof ?? null })));
  }

  list(room: RoomId): Promise<readonly Receipt[]> {
    return attempt(() => (this.selectAll.all(room) as JsonRow[]).map((r) => JSON.parse(r.body) as Receipt));
  }

  close(): void {
    if (this.opened.owns && this.opened.db.open) this.opened.db.close();
  }
}

const DEFAULT_PAGE_SIZE = 256;

export class SqliteCheckpointStore implements CheckpointStore {
  private readonly opened: Opened;
  private readonly pageSize: number;
  private readonly upsert: Database.Statement;
  private readonly selectLatest: Database.Statement;
  private readonly selectPage: Database.Statement;

  constructor(options: SqliteCheckpointStoreOptions) {
    const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
    if (!Number.isInteger(pageSize) || pageSize < 1) throw new RangeError("pageSize must be a positive integer");
    this.pageSize = pageSize;
    this.opened = open(
      options.database,
      `CREATE TABLE IF NOT EXISTS checkpoints (
         room TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL,
         PRIMARY KEY (room, seq)
       ) WITHOUT ROWID`,
    );
    const db = this.opened.db;
    this.upsert = db.prepare("INSERT OR REPLACE INTO checkpoints (room, seq, body) VALUES (?, ?, ?)");
    this.selectLatest = db.prepare("SELECT body FROM checkpoints WHERE room = ? ORDER BY seq DESC LIMIT 1");
    this.selectPage = db.prepare(
      "SELECT seq, body FROM checkpoints WHERE room = ? AND seq >= ? ORDER BY seq ASC LIMIT ?",
    );
  }

  put(room: RoomId, checkpoint: Checkpoint): Promise<void> {
    return attempt(() => void this.upsert.run(room, checkpoint.seq, JSON.stringify(checkpoint)));
  }

  latest(room: RoomId): Promise<Checkpoint | undefined> {
    return attempt(() => {
      const row = this.selectLatest.get(room) as JsonRow | undefined;
      return row === undefined ? undefined : (JSON.parse(row.body) as Checkpoint);
    });
  }

  async *list(room: RoomId): AsyncGenerator<Checkpoint, void, undefined> {
    let next = 0;
    for (;;) {
      const rows = this.selectPage.all(room, next, this.pageSize) as { seq: number; body: string }[];
      for (const row of rows) yield JSON.parse(row.body) as Checkpoint;
      const last = rows[rows.length - 1];
      if (last === undefined || rows.length < this.pageSize) return;
      next = last.seq + 1;
    }
  }

  close(): void {
    if (this.opened.owns && this.opened.db.open) this.opened.db.close();
  }
}

/** Runs a synchronous driver call and surfaces failures as a rejected promise. */
function attempt<T>(run: () => T): Promise<T> {
  try {
    return Promise.resolve(run());
  } catch (error) {
    return Promise.reject(error);
  }
}
