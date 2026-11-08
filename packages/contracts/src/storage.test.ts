import { describe, expect, it } from "vitest";
import type {
  Head,
  LogEntry,
  LogStore,
  Receipt,
  ReceiptStore,
  RoomId,
  Seq,
  Snapshot,
  SnapshotStore,
} from "./index.js";

const entry = (seq: Seq): LogEntry => ({
  seq,
  signedAction: { action: { type: "t", payload: null, actionId: `a${seq}`, baseSeq: seq - 1, actor: "u" } },
  prevHash: `h${seq - 1}`,
  hash: `h${seq}`,
  time: seq,
});

/** Minimal per-instance implementations prove the ports are implementable. */
function makeStores(): { log: LogStore; snaps: SnapshotStore; receipts: ReceiptStore } {
  const logs = new Map<RoomId, LogEntry[]>();
  const snaps = new Map<RoomId, Snapshot[]>();
  const receipts = new Map<RoomId, Receipt[]>();
  return {
    log: {
      async append(room, e) {
        logs.set(room, [...(logs.get(room) ?? []), e]);
      },
      async *read(room, from, to) {
        for (const e of logs.get(room) ?? []) if (e.seq >= from && e.seq <= to) yield e;
      },
      async head(room): Promise<Head> {
        const last = (logs.get(room) ?? []).at(-1);
        return last ? { seq: last.seq, hash: last.hash } : { seq: 0 };
      },
    },
    snaps: {
      async put(room, s) {
        snaps.set(room, [...(snaps.get(room) ?? []), s]);
      },
      async nearest(room, seq) {
        return (snaps.get(room) ?? []).filter((s) => s.seq <= seq).sort((a, b) => b.seq - a.seq)[0];
      },
    },
    receipts: {
      async put(room, r) {
        receipts.set(room, [...(receipts.get(room) ?? []), r]);
      },
      async list(room) {
        return receipts.get(room) ?? [];
      },
    },
  };
}

describe("storage ports", () => {
  it("LogStore streams an inclusive range and reports the head", async () => {
    const { log } = makeStores();
    expect(await log.head("r")).toEqual({ seq: 0 });
    for (const s of [1, 2, 3]) await log.append("r", entry(s));
    const seen: Seq[] = [];
    for await (const e of log.read("r", 2, 3)) seen.push(e.seq);
    expect(seen).toEqual([2, 3]);
    expect(await log.head("r")).toEqual({ seq: 3, hash: "h3" });
  });

  it("SnapshotStore returns the nearest snapshot at or below seq", async () => {
    const { snaps } = makeStores();
    await snaps.put("r", { seq: 5, state: {}, stateHash: "s5", time: 5 });
    await snaps.put("r", { seq: 10, state: {}, stateHash: "s10", time: 10 });
    expect((await snaps.nearest("r", 9))?.seq).toBe(5);
    expect(await snaps.nearest("r", 4)).toBeUndefined();
  });

  it("ReceiptStore lists receipts per room", async () => {
    const { receipts } = makeStores();
    await receipts.put("r", { seq: 1, digest: "d", anchor: "none", proof: null });
    expect(await receipts.list("r")).toHaveLength(1);
    expect(await receipts.list("other")).toHaveLength(0);
  });
});
