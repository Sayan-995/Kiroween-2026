import { describe, expect, it } from "vitest";
import { createMemoryReceiptStore, createMemorySnapshotStore } from "./index.js";

const snap = (seq: number, state: unknown = {}) => ({ seq, state, stateHash: `h${seq}`, time: seq });
const rcpt = (seq: number, anchor = "a") => ({ seq, digest: `d${seq}`, anchor, proof: { n: seq } });

describe("MemorySnapshotStore", () => {
  it("returns undefined when no snapshot is at or below seq", async () => {
    const s = createMemorySnapshotStore();
    expect(await s.nearest("r", 10)).toBeUndefined();
    await s.put("r", snap(5));
    expect(await s.nearest("r", 4)).toBeUndefined();
  });

  it("returns the greatest seq <= requested, regardless of put order", async () => {
    const s = createMemorySnapshotStore();
    for (const n of [10, 2, 6]) await s.put("r", snap(n));
    expect((await s.nearest("r", 5))?.seq).toBe(2);
    expect((await s.nearest("r", 6))?.seq).toBe(6);
    expect((await s.nearest("r", 99))?.seq).toBe(10);
  });

  it("replaces a snapshot with the same seq", async () => {
    const s = createMemorySnapshotStore();
    await s.put("r", { ...snap(3), stateHash: "old" });
    await s.put("r", { ...snap(3), stateHash: "new" });
    expect((await s.nearest("r", 3))?.stateHash).toBe("new");
  });

  it("isolates rooms and instances", async () => {
    const a = createMemorySnapshotStore();
    const b = createMemorySnapshotStore();
    await a.put("r1", snap(1));
    expect(await a.nearest("r2", 5)).toBeUndefined();
    expect(await b.nearest("r1", 5)).toBeUndefined();
  });

  it("does not expose stored state to caller mutation", async () => {
    const s = createMemorySnapshotStore();
    const input = { n: 1 };
    await s.put("r", snap(1, input));
    input.n = 2;
    const out = (await s.nearest("r", 1))?.state as { n: number };
    expect(out.n).toBe(1);
    out.n = 3;
    expect(((await s.nearest("r", 1))?.state as { n: number }).n).toBe(1);
  });

  it("matches a linear scan across many put orders and queries", async () => {
    let x = 12345; // fixed-seed generator keeps the test deterministic
    const next = (n: number): number => {
      x = (x * 1103515245 + 12345) % 2147483648;
      return x % n;
    };
    for (let round = 0; round < 200; round++) {
      const seqs = Array.from({ length: next(15) }, () => 1 + next(50));
      const s = createMemorySnapshotStore();
      for (const n of seqs) await s.put("r", snap(n));
      for (let q = 0; q <= 55; q += 5) {
        const expected = seqs.filter((n) => n <= q).sort((a, b) => b - a)[0];
        expect((await s.nearest("r", q))?.seq).toBe(expected);
      }
    }
  });
});

describe("MemoryReceiptStore", () => {
  it("lists an empty array for unknown rooms", async () => {
    expect(await createMemoryReceiptStore().list("r")).toEqual([]);
  });

  it("lists in ascending seq order, keeping arrival order for equal seq", async () => {
    const s = createMemoryReceiptStore();
    await s.put("r", rcpt(5));
    await s.put("r", rcpt(1));
    await s.put("r", rcpt(5, "b"));
    const list = await s.list("r");
    expect(list.map((r) => [r.seq, r.anchor])).toEqual([[1, "a"], [5, "a"], [5, "b"]]);
  });

  it("isolates rooms and instances", async () => {
    const a = createMemoryReceiptStore();
    const b = createMemoryReceiptStore();
    await a.put("r1", rcpt(1));
    expect(await a.list("r2")).toEqual([]);
    expect(await b.list("r1")).toEqual([]);
  });

  it("does not expose stored proofs to caller mutation", async () => {
    const s = createMemoryReceiptStore();
    const input = rcpt(1);
    await s.put("r", input);
    input.proof.n = 99;
    const [out] = await s.list("r");
    (out?.proof as { n: number }).n = 7;
    expect(((await s.list("r"))[0]?.proof as { n: number }).n).toBe(1);
  });
});
