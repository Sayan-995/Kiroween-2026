import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { createSha256 } from "@syncengine/canonical";
import type { Action, AppDefinition, Checkpoint, Receipt, Schema, Snapshot } from "@syncengine/contracts";
import { checkpointEveryNEntries, everyNEntries } from "@syncengine/replay";
import { createServer } from "@syncengine/rooms";
import { FakeClock } from "@syncengine/test-kit";
import { afterEach, describe, expect, it } from "vitest";
import {
  SqliteCheckpointStore,
  SqliteReceiptStore,
  SqliteSnapshotStore,
  createSqliteStores,
} from "./index.js";

const snap = (seq: number, state: unknown = { n: seq }): Snapshot => ({ seq, state, stateHash: `s${seq}`, time: seq });
const cp = (seq: number): Checkpoint => ({ seq, stateHash: `s${seq}`, entryHash: `h${seq}`, time: seq });
const rcpt = (seq: number, anchor = "a"): Receipt => ({ seq, digest: `d${seq}`, anchor, proof: { seq } });

const dirs: string[] = [];
const tempFile = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "syncengine-sqlite-"));
  dirs.push(dir);
  return join(dir, "room.db");
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("SqliteSnapshotStore", () => {
  it("returns the nearest snapshot at or below the seq, isolated per room", async () => {
    const s = new SqliteSnapshotStore({ database: ":memory:" });
    expect(await s.nearest("r", 10)).toBeUndefined();
    await s.put("r", snap(5));
    await s.put("r", snap(2));
    await s.put("other", snap(3));
    expect((await s.nearest("r", 4))?.seq).toBe(2);
    expect((await s.nearest("r", 5))?.seq).toBe(5);
    expect(await s.nearest("r", 1)).toBeUndefined();
    expect((await s.nearest("other", 9))?.seq).toBe(3);
  });

  it("replaces a snapshot with the same seq and returns independent copies", async () => {
    const s = new SqliteSnapshotStore({ database: ":memory:" });
    await s.put("r", snap(3, { v: 1 }));
    await s.put("r", snap(3, { v: 2 }));
    const got = await s.nearest("r", 3);
    expect(got?.state).toEqual({ v: 2 });
    (got?.state as { v: number }).v = 99;
    expect((await s.nearest("r", 3))?.state).toEqual({ v: 2 });
  });
});

describe("SqliteReceiptStore", () => {
  it("lists by seq, keeps arrival order for equal seq, and isolates rooms", async () => {
    const s = new SqliteReceiptStore({ database: ":memory:" });
    await s.put("r", rcpt(4, "first"));
    await s.put("r", rcpt(2));
    await s.put("r", rcpt(4, "second"));
    await s.put("other", rcpt(1));
    expect((await s.list("r")).map((r) => [r.seq, r.anchor])).toEqual([[2, "a"], [4, "first"], [4, "second"]]);
    expect(await s.list("none")).toEqual([]);
  });
});

describe("SqliteCheckpointStore", () => {
  it("returns the latest, streams in order across pages, replaces equal seq", async () => {
    const s = new SqliteCheckpointStore({ database: ":memory:", pageSize: 2 });
    expect(await s.latest("r")).toBeUndefined();
    for (const n of [3, 1, 5, 2, 4]) await s.put("r", cp(n));
    await s.put("r", { ...cp(5), stateHash: "new" });
    await s.put("other", cp(9));
    const seqs: number[] = [];
    for await (const c of s.list("r")) seqs.push(c.seq);
    expect(seqs).toEqual([1, 2, 3, 4, 5]);
    expect(await s.latest("r")).toEqual({ ...cp(5), stateHash: "new" });
  });

  it("rejects an invalid page size", () => {
    expect(() => new SqliteCheckpointStore({ database: ":memory:", pageSize: 0 })).toThrow(RangeError);
  });
});

describe("createSqliteStores", () => {
  it("shares one injected handle and leaves it open on close", async () => {
    const db = new Database(":memory:");
    const stores = createSqliteStores({ database: db });
    await stores.snapshots.put("r", snap(1));
    await stores.receipts.put("r", rcpt(1));
    stores.close();
    expect(db.open).toBe(true);
    expect((await new SqliteSnapshotStore({ database: db }).nearest("r", 1))?.seq).toBe(1);
    db.close();
  });

  it("persists every store across a reopen from file", async () => {
    const file = tempFile();
    const first = createSqliteStores({ database: file });
    await first.snapshots.put("r", snap(2));
    await first.receipts.put("r", rcpt(2));
    await first.checkpoints.put("r", cp(2));
    first.close();

    const second = createSqliteStores({ database: file });
    expect((await second.snapshots.nearest("r", 9))?.seq).toBe(2);
    expect(await second.receipts.list("r")).toEqual([rcpt(2)]);
    expect(await second.checkpoints.latest("r")).toEqual(cp(2));
    second.close();
  });
});

interface State {
  total: number;
}
interface Act {
  type: "add";
  payload: number;
}
const schema: Schema = { safeParse: () => ({ success: true }) };
const app: AppDefinition<State, Act> = {
  id: "sqlite-e2e",
  version: 1,
  actions: { add: { schema, policy: "strict", paths: () => ["/total"] } },
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};
const add = (i: number): Action => ({ type: "add", payload: i + 1, actionId: `a${i}`, baseSeq: i, actor: "alice" });

describe("server over SQLite stores", () => {
  const build = (file: string) => {
    const stores = createSqliteStores({ database: file });
    const server = createServer(app)
      .clock(new FakeClock(1_000))
      .store(stores.log)
      .hashAlgorithm(createSha256())
      .snapshotStore(stores.snapshots)
      .snapshotPolicy(everyNEntries(2))
      .checkpointStore(stores.checkpoints)
      .checkpointPolicy(checkpointEveryNEntries(2))
      .receiptStore(stores.receipts)
      .build();
    return { stores, server };
  };

  it("reopens from file with equal state and a passing verifyRoom", async () => {
    const file = tempFile();
    const room = "room-1";
    const first = build(file);
    await first.server.join(room, "alice");
    for (let i = 0; i < 5; i++) await first.server.submit(room, { action: add(i) });
    const before = await first.server.stateAt.at(room, 5);
    expect(before.state).toEqual({ total: 15 });
    expect(await first.server.verifyRoom(room)).toMatchObject({ ok: true });
    await first.server.close();
    first.stores.close();

    const second = build(file);
    expect(await second.stores.log.head(room)).toMatchObject({ seq: 5 });
    expect(await second.server.stateAt.at(room, 5)).toEqual(before);
    expect(await second.stores.snapshots.nearest(room, 5)).toBeDefined();
    expect(await second.stores.checkpoints.latest(room)).toBeDefined();
    expect(await second.server.verifyRoom(room)).toMatchObject({ ok: true });
    await second.server.close();
    second.stores.close();
  });
});
