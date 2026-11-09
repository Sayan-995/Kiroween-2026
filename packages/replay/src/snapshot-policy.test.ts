import { describe, expect, it } from "vitest";
import { anyOf, everyNEntries, never, onClose, type SnapshotPolicy } from "./snapshot-policy.js";

/** Walks seq 1..total, snapshotting whenever the policy says so; returns snapshot seqs. */
function simulate(policy: SnapshotPolicy, total: number, closeToo = false): number[] {
  const taken: number[] = [];
  let last = 0;
  for (let seq = 1; seq <= total; seq++) {
    if (policy.afterEntry({ seq, lastSnapshotSeq: last })) {
      taken.push(seq);
      last = seq;
    }
  }
  if (closeToo && policy.onClose({ seq: total, lastSnapshotSeq: last })) taken.push(total);
  return taken;
}

describe("snapshot policy", () => {
  it("everyNEntries snapshots every N entries and not on close", () => {
    expect(simulate(everyNEntries(3), 10, true)).toEqual([3, 6, 9]);
  });

  it("everyNEntries measures from the last snapshot, not from zero", () => {
    const p = everyNEntries(5);
    expect(p.afterEntry({ seq: 12, lastSnapshotSeq: 8 })).toBe(false);
    expect(p.afterEntry({ seq: 13, lastSnapshotSeq: 8 })).toBe(true);
  });

  it("everyNEntries rejects invalid N", () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => everyNEntries(bad)).toThrow(RangeError);
    }
  });

  it("onClose snapshots only when uncovered entries exist", () => {
    const p = onClose();
    expect(simulate(p, 5)).toEqual([]);
    expect(simulate(p, 5, true)).toEqual([5]);
    expect(p.onClose({ seq: 0, lastSnapshotSeq: 0 })).toBe(false);
    expect(p.onClose({ seq: 5, lastSnapshotSeq: 5 })).toBe(false);
  });

  it("anyOf combines policies", () => {
    const p = anyOf(everyNEntries(4), onClose());
    expect(simulate(p, 6, true)).toEqual([4, 6]);
    expect(simulate(p, 8, true)).toEqual([4, 8]);
  });

  it("never does not snapshot", () => {
    expect(simulate(never(), 20, true)).toEqual([]);
  });

  it("is deterministic for equal input", () => {
    const p = everyNEntries(2);
    const input = { seq: 7, lastSnapshotSeq: 4 };
    expect(p.afterEntry(input)).toBe(p.afterEntry(input));
  });
});
