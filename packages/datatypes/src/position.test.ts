import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { comparePositions, position, PositionError } from "./index.js";

describe("position.between", () => {
  it("is deterministic and orders list ends", () => {
    const first = position.between(null, null, 1);
    expect(position.between(null, null, 1)).toBe(first);
    const before = position.between(null, first, 2);
    const after = position.between(first, null, 3);
    expect(before < first && first < after).toBe(true);
  });

  it("gives concurrent inserts at one gap distinct keys ordered by seq", () => {
    const a = position.between(null, null, 1);
    const b = position.between(a, null, 2);
    const x = position.between(a, b, 7);
    const y = position.between(a, b, 9);
    expect(x).not.toBe(y);
    expect(a < x && x < y && y < b).toBe(true);
  });

  it("rejects invalid neighbours and seq", () => {
    expect(() => position.between("", null, 1)).toThrow(PositionError);
    expect(() => position.between("a0", null, 1)).toThrow(PositionError);
    expect(() => position.between("a-", null, 1)).toThrow(PositionError);
    expect(() => position.between("b", "a", 1)).toThrow(PositionError);
    expect(() => position.between(null, null, -1)).toThrow(PositionError);
    expect(() => position.between(null, null, 1.5)).toThrow(PositionError);
    expect(() => position.between(null, null, 2n ** 70n)).toThrow(PositionError);
  });
});

describe("position.between properties", () => {
  // Each step inserts at a random index with a strictly increasing seq, like log order.
  const inserts = fc.array(fc.nat({ max: 1000 }), { minLength: 1, maxLength: 60 });

  it("keeps keys unique and in the intended order after random inserts", () => {
    fc.assert(
      fc.property(inserts, (picks) => {
        const keys: string[] = [];
        picks.forEach((pick, i) => {
          const at = pick % (keys.length + 1);
          const key = position.between(keys[at - 1] ?? null, keys[at] ?? null, i + 1);
          keys.splice(at, 0, key);
        });
        for (let i = 1; i < keys.length; i++) {
          expect(comparePositions(keys[i - 1] as string, keys[i] as string)).toBeLessThan(0);
        }
      }),
    );
  });

  it("repeated inserts into one gap with any seq set stay strictly ordered by seq", () => {
    fc.assert(
      fc.property(inserts, fc.uniqueArray(fc.nat({ max: 1_000_000 }), { minLength: 2, maxLength: 20 }), (picks, seqs) => {
        const keys: string[] = [];
        picks.forEach((pick, i) => {
          const at = pick % (keys.length + 1);
          keys.splice(at, 0, position.between(keys[at - 1] ?? null, keys[at] ?? null, i + 1));
        });
        const at = (picks[0] as number) % (keys.length + 1);
        const lo = keys[at - 1] ?? null;
        const hi = keys[at] ?? null;
        const made = seqs.map((s) => ({ s, key: position.between(lo, hi, s) }));
        for (const { key } of made) {
          expect(lo === null || lo < key).toBe(true);
          expect(hi === null || key < hi).toBe(true);
        }
        const bySeq = [...made].sort((p, q) => p.s - q.s).map((m) => m.key);
        expect([...bySeq].sort()).toEqual(bySeq);
        expect(new Set(bySeq).size).toBe(bySeq.length);
      }),
    );
  });
});
