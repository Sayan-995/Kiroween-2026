import { createSha256 } from "@syncengine/canonical";
import type { Head, LogEntry, LogStore, RoomId, Seq, SignedAction } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { LogWriteError, LogWriter, createHeader, findChainBreak } from "./index.js";

const sha = createSha256();
const header = createHeader({ appId: "app", appVersion: 1, hashAlgorithm: sha });
const act = (n: number): SignedAction => ({
  action: { type: "t", payload: { n }, actionId: `a${n}`, baseSeq: n - 1, actor: "u" },
});

/** Test-local store: one array per room, contiguity enforced like a real adapter. */
function fakeStore(): LogStore & { rooms: Map<RoomId, LogEntry[]> } {
  const rooms = new Map<RoomId, LogEntry[]>();
  return {
    rooms,
    async append(room, entry) {
      const list = rooms.get(room) ?? [];
      if (entry.seq !== list.length + 1) throw new Error("non-contiguous");
      rooms.set(room, [...list, entry]);
    },
    async *read(room, from: Seq, to: Seq) {
      for (const e of rooms.get(room) ?? []) if (e.seq >= from && e.seq <= to) yield e;
    },
    async head(room): Promise<Head> {
      const last = (rooms.get(room) ?? []).at(-1);
      return last ? { seq: last.seq, hash: last.hash } : { seq: 0 };
    },
  };
}

const make = (store: LogStore, room = "r") =>
  new LogWriter({ store, room, header, hashAlgorithm: sha });

describe("LogWriter", () => {
  it("starts at seq 1 chained to the header and continues from the head", async () => {
    const store = fakeStore();
    const w = make(store);
    const a = await w.append(10, act(1));
    const b = await w.append(20, act(2), 2);
    expect([a.seq, b.seq]).toEqual([1, 2]);
    expect(b.prevHash).toBe(a.hash);
    expect(findChainBreak(sha, header, store.rooms.get("r") ?? [])).toBeUndefined();
  });

  it("rejects duplicate and out-of-order seq without storing anything", async () => {
    const store = fakeStore();
    const w = make(store);
    await w.append(10, act(1));
    const dup = await w.append(20, act(2), 1).catch((e: unknown) => e);
    expect(dup).toBeInstanceOf(LogWriteError);
    expect(dup).toMatchObject({ code: "DUPLICATE_SEQ", expected: 2 });
    const gap = await w.append(20, act(2), 5).catch((e: unknown) => e);
    expect(gap).toMatchObject({ code: "OUT_OF_ORDER_SEQ", expected: 2 });
    expect(store.rooms.get("r")).toHaveLength(1);
  });

  it("never changes existing entries and a second writer continues the chain", async () => {
    const store = fakeStore();
    const first = await make(store).append(10, act(1));
    const snapshot = JSON.stringify(store.rooms.get("r"));
    const second = await make(store).append(20, act(2));
    expect(second.prevHash).toBe(first.hash);
    expect(JSON.stringify(store.rooms.get("r")?.slice(0, 1))).toBe(
      JSON.stringify(JSON.parse(snapshot)),
    );
  });

  it("keeps rooms independent", async () => {
    const store = fakeStore();
    await make(store, "a").append(1, act(1));
    const b = await make(store, "b").append(1, act(1));
    expect(b.seq).toBe(1);
  });

  it("rejects a non-empty head without a hash", async () => {
    const store: LogStore = { ...fakeStore(), head: async () => ({ seq: 3 }) };
    await expect(make(store).append(1, act(4))).rejects.toMatchObject({ code: "INVALID_HEAD" });
  });
});
