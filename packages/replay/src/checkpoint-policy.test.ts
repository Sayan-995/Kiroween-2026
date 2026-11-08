import type { Checkpoint } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import {
  anyCheckpointPolicy,
  checkpointEveryNEntries,
  checkpointOnClose,
  neverCheckpoint,
  type CheckpointPolicy,
} from "./checkpoint-policy.js";

function cp(seq: number): Checkpoint {
  return { seq, stateHash: "s", entryHash: "e", time: seq };
}

/** Walks seq 1..total, checkpointing whenever the policy says so; returns checkpoint seqs. */
function simulate(policy: CheckpointPolicy, total: number, closeToo = false): number[] {
  const taken: number[] = [];
  let last: Checkpoint | undefined;
  for (let seq = 1; seq <= total; seq++) {
    if (policy.afterEntry({ seq, lastCheckpoint: last })) {
      taken.push(seq);
      last = cp(seq);
    }
  }
  if (closeToo && policy.onClose({ seq: total, lastCheckpoint: last })) taken.push(total);
  return taken;
}

describe("checkpoint policy", () => {
  it("checkpointEveryNEntries fires every N entries and not on close", () => {
    expect(simulate(checkpointEveryNEntries(3), 10, true)).toEqual([3, 6, 9]);
  });

  it("checkpointEveryNEntries measures from the last checkpoint", () => {
    const p = checkpointEveryNEntries(5);
    expect(p.afterEntry({ seq: 12, lastCheckpoint: cp(8) })).toBe(false);
    expect(p.afterEntry({ seq: 13, lastCheckpoint: cp(8) })).toBe(true);
  });

  it("checkpointEveryNEntries rejects invalid N", () => {
    for (const bad of [0, -1, 1.5, Number.NaN]) {
      expect(() => checkpointEveryNEntries(bad)).toThrow(RangeError);
    }
  });

  it("checkpointOnClose fires only when uncovered entries exist", () => {
    const p = checkpointOnClose();
    expect(simulate(p, 5)).toEqual([]);
    expect(simulate(p, 5, true)).toEqual([5]);
    expect(p.onClose({ seq: 0, lastCheckpoint: undefined })).toBe(false);
    expect(p.onClose({ seq: 5, lastCheckpoint: cp(5) })).toBe(false);
  });

  it("anyCheckpointPolicy combines policies", () => {
    const p = anyCheckpointPolicy(checkpointEveryNEntries(4), checkpointOnClose());
    expect(simulate(p, 6, true)).toEqual([4, 6]);
    expect(simulate(p, 8, true)).toEqual([4, 8]);
  });

  it("neverCheckpoint does not fire", () => {
    expect(simulate(neverCheckpoint(), 20, true)).toEqual([]);
  });

  it("is deterministic for equal input", () => {
    const p = checkpointEveryNEntries(2);
    const input = { seq: 7, lastCheckpoint: cp(4) };
    expect(p.afterEntry(input)).toBe(p.afterEntry(input));
  });
});
