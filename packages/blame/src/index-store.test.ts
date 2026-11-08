import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { LogEntry } from "@syncengine/contracts";
import { BlameIndex } from "./index-store.js";
import { diffPaths } from "./diff.js";

const entry = (seq: number, actor = "u1"): LogEntry =>
  ({
    seq,
    signedAction: { action: { type: "t", payload: null, actionId: `a${seq}`, baseSeq: 0, actor } },
    prevHash: "p",
    hash: "h",
    time: seq,
  }) as unknown as LogEntry;

describe("BlameIndex", () => {
  it("returns undefined for unknown paths", () => {
    expect(new BlameIndex().lastChange("/x")).toBeUndefined();
  });

  it("tracks the last change per path and at past sequence numbers", () => {
    const idx = new BlameIndex();
    idx.onApplied(entry(1, "a"), {}, { x: 1, y: 1 });
    idx.onApplied(entry(2, "b"), { x: 1, y: 1 }, { x: 2, y: 1 });
    idx.onApplied(entry(5, "c"), { x: 2, y: 1 }, { x: 3, y: 1 });
    expect(idx.lastChange("/x")).toEqual({ seq: 5, actionId: "a5", actor: "c" });
    expect(idx.lastChange("/x", 4)?.seq).toBe(2);
    expect(idx.lastChange("/x", 1)?.seq).toBe(1);
    expect(idx.lastChange("/x", 0)).toBeUndefined();
    expect(idx.lastChange("/y")?.seq).toBe(1);
    expect(idx.appliedSeq).toBe(5);
  });

  it("does not record unchanged paths and rejects out-of-order entries", () => {
    const idx = new BlameIndex();
    idx.onApplied(entry(3), { a: 1 }, { a: 1 });
    expect(idx.lastChange("/a")).toBeUndefined();
    expect(() => idx.onApplied(entry(3), {}, { a: 1 })).toThrow(RangeError);
  });

  it("returns ordered history up to `at` as a copy", () => {
    const idx = new BlameIndex();
    idx.onApplied(entry(1, "a"), {}, { x: 1 });
    idx.onApplied(entry(2, "b"), { x: 1 }, { x: 2 });
    idx.onApplied(entry(5, "c"), { x: 2 }, { x: 3 });
    expect(idx.history("/x").map((c) => c.seq)).toEqual([1, 2, 5]);
    expect(idx.history("/x", 4).map((c) => c.seq)).toEqual([1, 2]);
    expect(idx.history("/x", 0)).toEqual([]);
    expect(idx.history("/none")).toEqual([]);
    idx.history("/x").pop();
    idx.history("/x", 5).length = 0;
    expect(idx.history("/x")).toHaveLength(3);
  });

  it("history matches a brute-force scan", () => {
    const state = fc.record({ a: fc.integer({ min: 0, max: 2 }), b: fc.integer({ min: 0, max: 2 }) });
    fc.assert(
      fc.property(fc.array(state, { minLength: 1, maxLength: 12 }), fc.nat(14), (states, at) => {
        const idx = new BlameIndex();
        let prev: unknown = {};
        states.forEach((s, i) => {
          idx.onApplied(entry(i + 1), prev, s);
          prev = s;
        });
        for (const path of ["/a", "/b"]) {
          const expected: number[] = [];
          let before: unknown = {};
          states.forEach((s, i) => {
            if (i + 1 <= at && diffPaths(before, s).includes(path)) expected.push(i + 1);
            before = s;
          });
          expect(idx.history(path, at).map((c) => c.seq)).toEqual(expected);
        }
      }),
    );
  });

  it("changedSince reports changed paths for present and past sequence numbers", () => {
    const idx = new BlameIndex();
    idx.onApplied(entry(1, "a"), {}, { x: 1, y: 1 });
    idx.onApplied(entry(2, "b"), { x: 1, y: 1 }, { x: 2, y: 1 });
    idx.onApplied(entry(5, "c"), { x: 2, y: 1 }, { x: 3, y: 1 });
    const seqs = (r: ReturnType<BlameIndex["changedSince"]>) => r.map((c) => [c.path, c.change.seq]);
    expect(seqs(idx.changedSince(["/y", "/x", "/x", "/none"], 0))).toEqual([["/x", 5], ["/y", 1]]);
    expect(seqs(idx.changedSince(["/x", "/y"], 1))).toEqual([["/x", 5]]);
    expect(seqs(idx.changedSince(["/x", "/y"], 1, 3))).toEqual([["/x", 2]]);
    expect(idx.changedSince(["/x"], 5)).toEqual([]);
    expect(idx.changedSince([], 0)).toEqual([]);
  });

  it("changedSince matches a brute-force scan", () => {
    const state = fc.record({ a: fc.integer({ min: 0, max: 2 }), b: fc.integer({ min: 0, max: 2 }) });
    fc.assert(
      fc.property(
        fc.array(state, { minLength: 1, maxLength: 12 }),
        fc.nat(14),
        fc.option(fc.nat(14), { nil: undefined }),
        (states, since, at) => {
          const idx = new BlameIndex();
          let prev: unknown = {};
          states.forEach((s, i) => {
            idx.onApplied(entry(i + 1), prev, s);
            prev = s;
          });
          const expected: (string | number)[][] = [];
          for (const path of ["/a", "/b"]) {
            let last: number | undefined;
            let before: unknown = {};
            states.forEach((s, i) => {
              const seq = i + 1;
              if (seq > since && (at === undefined || seq <= at) && diffPaths(before, s).includes(path)) last = seq;
              before = s;
            });
            if (last !== undefined) expected.push([path, last]);
          }
          const got = idx.changedSince(["/b", "/a"], since, at).map((c) => [c.path, c.change.seq]);
          expect(got).toEqual(expected);
        },
      ),
    );
  });

  it("matches a brute-force scan", () => {
    const state = fc.record({ a: fc.integer({ min: 0, max: 2 }), b: fc.integer({ min: 0, max: 2 }) });
    fc.assert(
      fc.property(fc.array(state, { minLength: 1, maxLength: 12 }), fc.nat(14), (states, at) => {
        const idx = new BlameIndex();
        let prev: unknown = {};
        states.forEach((s, i) => {
          idx.onApplied(entry(i + 1), prev, s);
          prev = s;
        });
        for (const path of ["/a", "/b"]) {
          let expected: number | undefined;
          let before: unknown = {};
          states.forEach((s, i) => {
            if (i + 1 <= at && diffPaths(before, s).includes(path)) expected = i + 1;
            before = s;
          });
          expect(idx.lastChange(path, at)?.seq).toBe(expected);
        }
      }),
    );
  });

  it("changedSince reports changed paths for present and past sequence numbers", () => {
    const idx = new BlameIndex();
    idx.onApplied(entry(1, "a"), {}, { x: 1, y: 1 });
    idx.onApplied(entry(2, "b"), { x: 1, y: 1 }, { x: 2, y: 1 });
    idx.onApplied(entry(5, "c"), { x: 2, y: 1 }, { x: 3, y: 1 });
    const seqs = (r: ReturnType<BlameIndex["changedSince"]>) => r.map((c) => [c.path, c.change.seq]);
    expect(seqs(idx.changedSince(["/y", "/x", "/x", "/none"], 0))).toEqual([["/x", 5], ["/y", 1]]);
    expect(seqs(idx.changedSince(["/x", "/y"], 1))).toEqual([["/x", 5]]);
    expect(seqs(idx.changedSince(["/x", "/y"], 1, 3))).toEqual([["/x", 2]]);
    expect(idx.changedSince(["/x"], 5)).toEqual([]);
    expect(idx.changedSince([], 0)).toEqual([]);
  });

  it("changedSince matches a brute-force scan", () => {
    const state = fc.record({ a: fc.integer({ min: 0, max: 2 }), b: fc.integer({ min: 0, max: 2 }) });
    fc.assert(
      fc.property(
        fc.array(state, { minLength: 1, maxLength: 12 }),
        fc.nat(14),
        fc.option(fc.nat(14), { nil: undefined }),
        (states, since, at) => {
          const idx = new BlameIndex();
          let prev: unknown = {};
          states.forEach((s, i) => {
            idx.onApplied(entry(i + 1), prev, s);
            prev = s;
          });
          const expected: [string, number][] = [];
          for (const path of ["/a", "/b"]) {
            let last: number | undefined;
            let before: unknown = {};
            states.forEach((s, i) => {
              const seq = i + 1;
              if (seq > since && (at === undefined || seq <= at) && diffPaths(before, s).includes(path)) last = seq;
              before = s;
            });
            if (last !== undefined) expected.push([path, last]);
          }
          const got = idx.changedSince(["/b", "/a"], since, at).map((c) => [c.path, c.change.seq]);
          expect(got).toEqual(expected);
        },
      ),
    );
  });
});