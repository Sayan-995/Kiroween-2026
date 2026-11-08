import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import type { LogEntry, SignedAction } from "@syncengine/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { PACKAGE_NAME, SqliteLogStoreError, createSqliteLogStore } from "./index.js";

const act = (n: number): SignedAction => ({
  action: { type: "t", payload: { n }, actionId: `a${n}`, baseSeq: n - 1, actor: "u" },
});
const entry = (seq: number): LogEntry => ({
  seq,
  signedAction: act(seq),
  prevHash: `p${seq}`,
  hash: `h${seq}`,
  time: seq,
});

async function collect(it: AsyncIterable<LogEntry>): Promise<LogEntry[]> {
  const out: LogEntry[] = [];
  for await (const e of it) out.push(e);
  return out;
}
const seqs = async (it: AsyncIterable<LogEntry>): Promise<number[]> => (await collect(it)).map((e) => e.seq);

const memory = (pageSize?: number) => createSqliteLogStore({ database: ":memory:", ...(pageSize === undefined ? {} : { pageSize }) });

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("SqliteLogStore", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/persistence-sqlite");
  });

  it("reports an empty head as seq 0 without a hash", async () => {
    expect(await memory().head("r")).toEqual({ seq: 0 });
  });

  it("appends contiguously and reports seq and hash of the last entry", async () => {
    const store = memory();
    await store.append("r", entry(1));
    await store.append("r", entry(2));
    expect(await store.head("r")).toEqual({ seq: 2, hash: "h2" });
  });

  it("rejects duplicate, skipped and non-starting seq with a typed error and stores nothing", async () => {
    const store = memory();
    await expect(store.append("r", entry(2))).rejects.toMatchObject({ code: "NON_CONTIGUOUS_SEQ", expected: 1, actual: 2 });
    await store.append("r", entry(1));
    await expect(store.append("r", entry(1))).rejects.toBeInstanceOf(SqliteLogStoreError);
    await expect(store.append("r", entry(3))).rejects.toMatchObject({ expected: 2, actual: 3 });
    expect(await store.head("r")).toEqual({ seq: 1, hash: "h1" });
  });

  it("reads an inclusive range in ascending order and clamps to the log", async () => {
    const store = memory();
    for (let i = 1; i <= 5; i++) await store.append("r", entry(i));
    expect(await seqs(store.read("r", 2, 4))).toEqual([2, 3, 4]);
    expect(await seqs(store.read("r", 0, 99))).toEqual([1, 2, 3, 4, 5]);
    expect(await seqs(store.read("r", 4, 2))).toEqual([]);
    expect(await seqs(store.read("none", 1, 5))).toEqual([]);
  });

  it("pages through ranges that span several pages, including exact page multiples", async () => {
    const store = memory(3);
    for (let i = 1; i <= 9; i++) await store.append("r", entry(i));
    expect(await seqs(store.read("r", 1, 9))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(await seqs(store.read("r", 2, 8))).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });

  it("round-trips entries unchanged", async () => {
    const store = memory();
    await store.append("r", entry(1));
    expect(await collect(store.read("r", 1, 1))).toEqual([entry(1)]);
  });

  it("isolates rooms and instances", async () => {
    const a = memory();
    const b = memory();
    await a.append("r1", entry(1));
    await a.append("r1", entry(2));
    await a.append("r2", entry(1));
    expect((await a.head("r1")).seq).toBe(2);
    expect((await a.head("r2")).seq).toBe(1);
    expect((await b.head("r1")).seq).toBe(0);
    expect(await seqs(a.read("r2", 1, 9))).toEqual([1]);
  });

  it("persists across reopen from a file and keeps enforcing continuity", async () => {
    const dir = mkdtempSync(join(tmpdir(), "syncengine-sqlite-"));
    dirs.push(dir);
    const path = join(dir, "log.db");
    const first = createSqliteLogStore({ database: path });
    await first.append("r", entry(1));
    await first.append("r", entry(2));
    first.close();

    const second = createSqliteLogStore({ database: path });
    expect(await second.head("r")).toEqual({ seq: 2, hash: "h2" });
    expect(await collect(second.read("r", 1, 2))).toEqual([entry(1), entry(2)]);
    await expect(second.append("r", entry(2))).rejects.toMatchObject({ expected: 3 });
    await second.append("r", entry(3));
    second.close();
  });

  it("uses an injected handle without closing it", async () => {
    const db = new Database(":memory:");
    const store = createSqliteLogStore({ database: db });
    await store.append("r", entry(1));
    store.close();
    expect(db.open).toBe(true);
    db.close();
  });
});
