import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { AppDefinition, LogEntry, LogStore, SeededRng } from "@syncengine/contracts";
import { BlameIndex } from "./index-store.js";
import { rebuildBlameIndex } from "./rebuild.js";

/** Nested state: top-level keys, a nested object, and an array. */
interface State {
  top: Record<string, number>;
  nested: Record<string, Record<string, number>>;
  arr: number[];
}

type Op =
  | { op: "set"; key: string; value: number }
  | { op: "del"; key: string }
  | { op: "setNested"; outer: string; key: string; value: number }
  | { op: "delNested"; outer: string }
  | { op: "push"; value: number }
  | { op: "pop" }
  | { op: "setIdx"; index: number; value: number };

const KEYS = ["a", "b", "k/1", "t~"];
const OUTERS = ["x", "y/z"];

const without = <T>(obj: Record<string, T>, key: string): Record<string, T> => {
  const copy = { ...obj };
  delete copy[key];
  return copy;
};

const app = {
  version: 1,
  actions: {},
  initialState: (): State => ({ top: {}, nested: {}, arr: [] }),
  validate: () => ({ ok: true }),
  apply: (s: State, a: Op): State => {
    switch (a.op) {
      case "set":
        return { ...s, top: { ...s.top, [a.key]: a.value } };
      case "del":
        return { ...s, top: without(s.top, a.key) };
      case "setNested":
        return {
          ...s,
          nested: { ...s.nested, [a.outer]: { ...(s.nested[a.outer] ?? {}), [a.key]: a.value } },
        };
      case "delNested":
        return { ...s, nested: without(s.nested, a.outer) };
      case "push":
        return { ...s, arr: [...s.arr, a.value] };
      case "pop":
        return { ...s, arr: s.arr.slice(0, -1) };
      case "setIdx":
        return s.arr.length === 0
          ? s
          : { ...s, arr: s.arr.map((v, i) => (i === a.index % s.arr.length ? a.value : v)) };
    }
  },
} as unknown as AppDefinition<State, Op>;

const rngFor = (): SeededRng => ({}) as unknown as SeededRng;

const entryOf = (seq: number, action: Op, actor: string): LogEntry =>
  ({
    seq,
    signedAction: { action: { ...action, actionId: `a${seq}`, actor } },
    prevHash: "p",
    hash: "h",
    time: seq,
  }) as unknown as LogEntry;

const storeOf = (entries: LogEntry[]): LogStore => ({
  append: async () => {},
  head: async () => ({ seq: entries.length }),
  read: (_room, from, to) =>
    (async function* () {
      for (const e of entries) if (e.seq >= from && e.seq <= to) yield e;
    })(),
});

const apply = (s: State, e: LogEntry): State => app.apply(s, e.signedAction.action as unknown as Op, {} as never);

// ---------------------------------------------------------------------------
// Independent reference: flatten each state to a pointer -> value map, then compare
// pointer by pointer. Deliberately shares no code with diffPaths or BlameIndex.
// ---------------------------------------------------------------------------

const enc = (k: string): string => k.split("~").join("~0").split("/").join("~1");
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function flatten(value: unknown, pointer: string, into: Map<string, unknown>): void {
  into.set(pointer, value);
  if (Array.isArray(value)) value.forEach((v, i) => flatten(v, `${pointer}/${i}`, into));
  else if (isObj(value)) for (const k of Object.keys(value)) flatten(value[k], `${pointer}/${enc(k)}`, into);
}

const parentOf = (pointer: string): string => pointer.slice(0, pointer.lastIndexOf("/"));

/** A pointer is reported when its value differs and its parent is a same-kind container on both sides. */
function refDiff(before: unknown, after: unknown): Set<string> {
  const a = new Map<string, unknown>();
  const b = new Map<string, unknown>();
  flatten(before, "", a);
  flatten(after, "", b);
  const out = new Set<string>();
  for (const p of new Set([...a.keys(), ...b.keys()])) {
    const va = a.get(p);
    const vb = b.get(p);
    if (a.has(p) && b.has(p)) {
      const bothContainers = (Array.isArray(va) && Array.isArray(vb)) || (isObj(va) && isObj(vb));
      if (bothContainers || isDeepStrictEqual(va, vb)) continue;
    }
    if (p !== "") {
      const parent = parentOf(p);
      const pa = a.get(parent);
      const pb = b.get(parent);
      const sameKind = (Array.isArray(pa) && Array.isArray(pb)) || (isObj(pa) && isObj(pb));
      if (!sameKind) continue;
    }
    out.add(p);
  }
  return out;
}

interface RefChange {
  seq: number;
  actionId: string;
  actor: string;
}

/** Replays from scratch and records, per pointer, the ordered changes. */
function bruteForce(entries: LogEntry[]): Map<string, RefChange[]> {
  const byPath = new Map<string, RefChange[]>();
  let state = app.initialState({} as never);
  for (const e of entries) {
    const next = apply(state, e);
    const { actionId, actor } = e.signedAction.action;
    for (const p of refDiff(state, next)) {
      const list = byPath.get(p) ?? [];
      list.push({ seq: e.seq, actionId, actor });
      byPath.set(p, list);
    }
    state = next;
  }
  return byPath;
}

const upTo = (list: RefChange[] | undefined, at: number): RefChange[] =>
  (list ?? []).filter((c) => c.seq <= at);

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

const key = fc.constantFrom(...KEYS);
const outer = fc.constantFrom(...OUTERS);
const value = fc.integer({ min: 0, max: 3 });
const op: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ op: fc.constant("set" as const), key, value }),
  fc.record({ op: fc.constant("del" as const), key }),
  fc.record({ op: fc.constant("setNested" as const), outer, key, value }),
  fc.record({ op: fc.constant("delNested" as const), outer }),
  fc.record({ op: fc.constant("push" as const), value }),
  fc.constant({ op: "pop" as const }),
  fc.record({ op: fc.constant("setIdx" as const), index: fc.nat(5), value }),
);

const log = fc
  .array(fc.tuple(op, fc.constantFrom("u1", "u2", "u3")), { maxLength: 40 })
  .map((items) => items.map(([a, actor], i) => entryOf(i + 1, a, actor)));

/** Universe of paths to query: every path ever changed plus a few that never are. */
const queryPaths = (ref: Map<string, RefChange[]>): string[] => [
  ...ref.keys(),
  "",
  "/arr/9",
  "/never",
  "/nested/x/zzz",
];

const toPlain = (c: { seq: number; actionId: string; actor: string } | undefined) =>
  c === undefined ? undefined : { seq: c.seq, actionId: c.actionId, actor: c.actor };

describe("BlameIndex against a brute-force log scan", () => {
  it("reference diff reports deepest added, removed and changed paths", () => {
    const before = { top: { a: 1 }, nested: { x: { a: 1 } }, arr: [1, 2] };
    const after = { top: { b: 1 }, nested: {}, arr: [1, 3, 4] };
    expect([...refDiff(before, after)].sort()).toEqual(
      ["/arr/1", "/arr/2", "/nested/x", "/top/a", "/top/b"].sort(),
    );
  });

  it("lastChange and history match, now and at any past seq", () => {
    fc.assert(
      fc.property(log, fc.array(fc.integer({ min: -1, max: 45 }), { minLength: 1, maxLength: 5 }), (entries, ats) => {
        const idx = new BlameIndex();
        let state = app.initialState({} as never);
        for (const e of entries) {
          const next = apply(state, e);
          idx.onApplied(e, state, next);
          state = next;
        }
        const ref = bruteForce(entries);
        for (const p of queryPaths(ref)) {
          const all = ref.get(p) ?? [];
          expect(idx.history(p).map(toPlain)).toEqual(all);
          expect(toPlain(idx.lastChange(p))).toEqual(all[all.length - 1]);
          for (const at of ats) {
            const sub = upTo(all, at);
            expect(idx.history(p, at).map(toPlain)).toEqual(sub);
            expect(toPlain(idx.lastChange(p, at))).toEqual(sub[sub.length - 1]);
          }
        }
      }),
    );
  });

  it("changedSince matches for present and past `at` with multiple actors", () => {
    fc.assert(
      fc.property(
        log,
        fc.integer({ min: -1, max: 45 }),
        fc.option(fc.integer({ min: -1, max: 45 }), { nil: undefined }),
        (entries, since, at) => {
          const idx = new BlameIndex();
          let state = app.initialState({} as never);
          for (const e of entries) {
            const next = apply(state, e);
            idx.onApplied(e, state, next);
            state = next;
          }
          const ref = bruteForce(entries);
          const paths = queryPaths(ref);
          const expected = [...new Set(paths)]
            .sort()
            .flatMap((path) => {
              const window = (ref.get(path) ?? []).filter(
                (c) => c.seq > since && (at === undefined || c.seq <= at),
              );
              const change = window[window.length - 1];
              return change === undefined ? [] : [{ path, change }];
            });
          const actual = idx
            .changedSince(paths, since, at)
            .map((r) => ({ path: r.path, change: toPlain(r.change) }));
          expect(actual).toEqual(expected);
        },
      ),
    );
  });

  it("rebuildBlameIndex equals the live index and the reference", async () => {
    await fc.assert(
      fc.asyncProperty(log, async (entries) => {
        const live = new BlameIndex();
        let state = app.initialState({} as never);
        for (const e of entries) {
          const next = apply(state, e);
          live.onApplied(e, state, next);
          state = next;
        }
        const rebuilt = await rebuildBlameIndex({ app, store: storeOf(entries), room: "r", rngFor });
        const ref = bruteForce(entries);
        expect(rebuilt.appliedSeq).toBe(live.appliedSeq);
        for (const p of queryPaths(ref)) {
          expect(rebuilt.history(p)).toEqual(live.history(p));
          expect(rebuilt.history(p).map(toPlain)).toEqual(ref.get(p) ?? []);
        }
      }),
    );
  });
});
