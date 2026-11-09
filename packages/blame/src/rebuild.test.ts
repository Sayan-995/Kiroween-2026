import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { AppDefinition, LogEntry, LogStore, SeededRng } from "@syncengine/contracts";
import { BlameIndex } from "./index-store.js";
import { BlameRebuildError, rebuildBlameIndex } from "./rebuild.js";

type State = Record<string, number>;
interface SetAction {
  key: string;
  value: number;
}

const app = {
  version: 1,
  actions: {},
  initialState: () => ({}),
  validate: () => ({ ok: true }),
  apply: (s: State, a: SetAction) => ({ ...s, [a.key]: a.value }),
} as unknown as AppDefinition<State, SetAction>;

const rngFor = (): SeededRng => ({}) as unknown as SeededRng;

const entryOf = (seq: number, action: SetAction, actor: string): LogEntry =>
  ({
    seq,
    signedAction: { action: { ...action, actionId: `a${seq}`, actor } },
    prevHash: "p",
    hash: "h",
    time: seq,
  }) as unknown as LogEntry;

function storeOf(entries: LogEntry[], seen?: { max: number }): LogStore {
  return {
    append: async () => {},
    head: async () => ({ seq: entries.length }),
    read: (_room, from, to) =>
      (async function* () {
        for (const e of entries) {
          if (e.seq < from || e.seq > to) continue;
          if (seen) seen.max = Math.max(seen.max, to);
          yield e;
        }
      })(),
  };
}

function incremental(entries: LogEntry[]): BlameIndex {
  const idx = new BlameIndex();
  let state: State = {};
  for (const e of entries) {
    const before = state;
    state = app.apply(before, e.signedAction.action as unknown as SetAction, {} as never);
    idx.onApplied(e, before, state);
  }
  return idx;
}

const PATHS = ["/a", "/b", "/c"];
const snapshot = (idx: BlameIndex) => PATHS.map((p) => idx.history(`/${p.slice(1)}`));

describe("rebuildBlameIndex", () => {
  it("returns an empty index for an empty log", async () => {
    const idx = await rebuildBlameIndex({ app, store: storeOf([]), room: "r", rngFor });
    expect(idx.appliedSeq).toBe(-1);
  });

  it("fails on a gap in the stream", async () => {
    const entries = [entryOf(1, { key: "a", value: 1 }, "u"), entryOf(3, { key: "a", value: 2 }, "u")];
    const store = { ...storeOf(entries), head: async () => ({ seq: 2 }) };
    await expect(rebuildBlameIndex({ app, store, room: "r", rngFor })).rejects.toBeInstanceOf(
      BlameRebuildError,
    );
  });

  it("reads only up to the head captured at start and yields periodically", async () => {
    const entries = [1, 2, 3, 4, 5].map((n) => entryOf(n, { key: "a", value: n }, "u"));
    const seen = { max: 0 };
    let yields = 0;
    const idx = await rebuildBlameIndex({
      app,
      store: storeOf(entries, seen),
      room: "r",
      rngFor,
      yieldEvery: 2,
      yieldControl: async () => {
        yields++;
      },
    });
    expect(seen.max).toBe(5);
    expect(yields).toBe(2);
    expect(idx.lastChange("/a")?.seq).toBe(5);
  });

  it("equals the incrementally built index for any log", async () => {
    const action = fc.record({
      key: fc.constantFrom("a", "b", "c"),
      value: fc.integer({ min: 0, max: 3 }),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(fc.tuple(action, fc.constantFrom("u1", "u2")), { maxLength: 40 }), async (items) => {
        const entries = items.map(([a, actor], i) => entryOf(i + 1, a, actor));
        const rebuilt = await rebuildBlameIndex({ app, store: storeOf(entries), room: "r", rngFor });
        const live = incremental(entries);
        expect(snapshot(rebuilt)).toEqual(snapshot(live));
        expect(rebuilt.appliedSeq).toBe(live.appliedSeq);
      }),
    );
  });
});
