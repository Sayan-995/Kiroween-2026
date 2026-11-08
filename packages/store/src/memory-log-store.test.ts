import { createSha256 } from "@syncengine/canonical";
import type { LogEntry, SignedAction } from "@syncengine/contracts";
import { LogReader, LogWriter, createHeader, findChainBreak } from "@syncengine/log";
import { describe, expect, it } from "vitest";
import { LogStoreError, createMemoryLogStore } from "./index.js";

const sha = createSha256();
const header = createHeader({ appId: "app", appVersion: 1, hashAlgorithm: sha });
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

async function collect(it: AsyncIterable<LogEntry>): Promise<number[]> {
  const out: number[] = [];
  for await (const e of it) out.push(e.seq);
  return out;
}

describe("MemoryLogStore", () => {
  it("reports an empty head as seq 0 without a hash", async () => {
    expect(await createMemoryLogStore().head("r")).toEqual({ seq: 0 });
  });

  it("appends contiguously and reports seq and hash of the last entry", async () => {
    const store = createMemoryLogStore();
    await store.append("r", entry(1));
    await store.append("r", entry(2));
    expect(await store.head("r")).toEqual({ seq: 2, hash: "h2" });
  });

  it("rejects duplicate, skipped and non-starting seq with a typed error and stores nothing", async () => {
    const store = createMemoryLogStore();
    await expect(store.append("r", entry(2))).rejects.toMatchObject({ code: "NON_CONTIGUOUS_SEQ", expected: 1, actual: 2 });
    await store.append("r", entry(1));
    await expect(store.append("r", entry(1))).rejects.toBeInstanceOf(LogStoreError);
    await expect(store.append("r", entry(3))).rejects.toMatchObject({ expected: 2, actual: 3 });
    expect(await store.head("r")).toEqual({ seq: 1, hash: "h1" });
  });

  it("reads an inclusive range in ascending order and clamps to the log", async () => {
    const store = createMemoryLogStore();
    for (let i = 1; i <= 5; i++) await store.append("r", entry(i));
    expect(await collect(store.read("r", 2, 4))).toEqual([2, 3, 4]);
    expect(await collect(store.read("r", 0, 99))).toEqual([1, 2, 3, 4, 5]);
    expect(await collect(store.read("r", 4, 2))).toEqual([]);
    expect(await collect(store.read("none", 1, 5))).toEqual([]);
  });

  it("isolates rooms and instances", async () => {
    const a = createMemoryLogStore();
    const b = createMemoryLogStore();
    await a.append("r1", entry(1));
    await a.append("r1", entry(2));
    await a.append("r2", entry(1));
    expect((await a.head("r1")).seq).toBe(2);
    expect((await a.head("r2")).seq).toBe(1);
    expect((await b.head("r1")).seq).toBe(0);
  });

  it("round-trips a verified chain through LogWriter and LogReader", async () => {
    const store = createMemoryLogStore();
    const writer = new LogWriter({ store, room: "r", header, hashAlgorithm: sha });
    const written: LogEntry[] = [];
    for (let i = 1; i <= 4; i++) written.push(await writer.append(i * 10, act(i)));
    const reader = new LogReader({ store, room: "r" });
    const read: LogEntry[] = [];
    for await (const e of reader.all()) read.push(e);
    expect(read).toEqual(written);
    expect(findChainBreak(sha, header, read)).toBeUndefined();
    expect((await store.head("r")).hash).toBe(written[3]?.hash);
  });
});
