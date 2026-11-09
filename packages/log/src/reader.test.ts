import { createSha256 } from "@syncengine/canonical";
import type { Head, LogEntry, LogStore, RoomId, SignedAction } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { LogReader, LogWriter, createHeader } from "./index.js";

const sha = createSha256();
const header = createHeader({ appId: "app", appVersion: 1, hashAlgorithm: sha });
const act = (n: number): SignedAction => ({
  action: { type: "t", payload: { n }, actionId: `a${n}`, baseSeq: n - 1, actor: "u" },
});

/** Test-local store that counts how many entries were pulled through `read`. */
function fakeStore() {
  const rooms = new Map<RoomId, LogEntry[]>();
  const stats = { pulled: 0, reads: 0 };
  const store: LogStore = {
    async append(room, entry) {
      rooms.set(room, [...(rooms.get(room) ?? []), entry]);
    },
    async *read(room, from, to) {
      stats.reads++;
      for (const e of rooms.get(room) ?? []) {
        if (e.seq < from || e.seq > to) continue;
        stats.pulled++;
        yield e;
      }
    },
    async head(room): Promise<Head> {
      const last = (rooms.get(room) ?? []).at(-1);
      return last ? { seq: last.seq, hash: last.hash } : { seq: 0 };
    },
  };
  return { store, stats };
}

async function seeded(count: number, room = "r") {
  const f = fakeStore();
  const w = new LogWriter({ store: f.store, room, header, hashAlgorithm: sha });
  for (let i = 1; i <= count; i++) await w.append(i * 10, act(i));
  return { ...f, reader: new LogReader({ store: f.store, room }) };
}

async function seqs(it: AsyncIterable<LogEntry>): Promise<number[]> {
  const out: number[] = [];
  for await (const e of it) out.push(e.seq);
  return out;
}

describe("LogReader", () => {
  it("streams an inclusive range, from a seq to head, and the whole log", async () => {
    const { reader } = await seeded(5);
    expect(await seqs(reader.range(2, 4))).toEqual([2, 3, 4]);
    expect(await seqs(reader.fromSeq(4))).toEqual([4, 5]);
    expect(await seqs(reader.all())).toEqual([1, 2, 3, 4, 5]);
    expect(await seqs(reader.fromSeq(9))).toEqual([]);
  });

  it("yields nothing for an empty range without reading the store", async () => {
    const { reader, stats } = await seeded(3);
    expect(await seqs(reader.range(3, 2))).toEqual([]);
    expect(stats.reads).toBe(0);
  });

  it("rejects invalid bounds", async () => {
    const { reader } = await seeded(1);
    await expect(seqs(reader.range(-1, 2))).rejects.toThrow(RangeError);
    await expect(seqs(reader.fromSeq(1.5))).rejects.toThrow(RangeError);
  });

  it("is lazy: stopping early pulls only the entries consumed", async () => {
    const { reader, stats } = await seeded(100);
    for await (const e of reader.all()) if (e.seq === 3) break;
    expect(stats.pulled).toBe(3);
  });

  it("gets one entry or undefined, and rooms stay isolated", async () => {
    const { reader, store } = await seeded(3);
    expect((await reader.get(2))?.seq).toBe(2);
    expect(await reader.get(7)).toBeUndefined();
    expect(await seqs(new LogReader({ store, room: "other" }).all())).toEqual([]);
  });
});
