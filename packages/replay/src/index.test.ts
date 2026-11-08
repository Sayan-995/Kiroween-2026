import { describe, expect, it } from "vitest";
import type {
  AppDefinition,
  Head,
  LogEntry,
  LogStore,
  Snapshot,
  SnapshotStore,
} from "@syncengine/contracts";
import { PACKAGE_NAME, ReplayError, StateReconstructor } from "./index.js";

type Act = { type: "add"; payload: { n: number } };

interface Seen {
  total: number;
  seqs: number[];
  rolls: number[];
}

let validateCalls = 0;

const app: AppDefinition<Seen, Act> = {
  id: "t",
  version: 1,
  actions: {},
  initialState: () => ({ total: 0, seqs: [], rolls: [] }),
  validate: () => {
    validateCalls += 1;
    return { ok: false, message: "never consulted during replay" };
  },
  apply: (s, a, ctx) => ({
    total: s.total + a.payload.n,
    seqs: [...s.seqs, ctx.seq],
    rolls: [...s.rolls, ctx.rng.nextInt(1000)],
  }),
};

function entry(seq: number, n: number): LogEntry {
  return {
    seq,
    time: seq * 10,
    prevHash: `h${seq - 1}`,
    hash: `h${seq}`,
    signedAction: {
      action: { type: "add", payload: { n }, actionId: `a${seq}`, baseSeq: 0, actor: "u1" },
    },
  };
}

function storeOf(entries: readonly LogEntry[]): LogStore {
  return {
    append: () => Promise.reject(new Error("read only")),
    head: (): Promise<Head> => Promise.resolve({ seq: entries.length }),
    read: async function* (_room, from, to) {
      for (const e of entries) if (e.seq >= from && e.seq <= to) yield e;
    },
  };
}

const rngFor = (seq: number) => ({ nextInt: (max: number) => (seq * 7) % max });
const entries = [entry(1, 5), entry(2, 3), entry(3, 10)];

describe("replay", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/replay");
  });

  it("returns the initial state at seq 0", async () => {
    const r = new StateReconstructor({ app, store: storeOf(entries), rngFor });
    expect(await r.at("r", 0)).toEqual({ seq: 0, state: { total: 0, seqs: [], rolls: [] } });
  });

  it("applies entries in order from genesis up to the requested seq", async () => {
    const r = new StateReconstructor({ app, store: storeOf(entries), rngFor });
    const at2 = await r.at("r", 2);
    expect(at2.seq).toBe(2);
    expect(at2.state).toEqual({ total: 8, seqs: [1, 2], rolls: [7, 14] });
    expect((await r.latest("r")).state.total).toBe(18);
  });

  it("is repeatable and never runs validate", async () => {
    const r = new StateReconstructor({ app, store: storeOf(entries), rngFor });
    const a = await r.at("r", 3);
    const b = await r.at("r", 3);
    expect(a).toEqual(b);
    expect(validateCalls).toBe(0);
  });

  it("passes the injected role to apply", async () => {
    const roles: string[] = [];
    const spy: AppDefinition<Seen, Act> = {
      ...app,
      apply: (s, a, ctx) => {
        roles.push(ctx.role);
        return app.apply(s, a, ctx);
      },
    };
    const r = new StateReconstructor({ app: spy, store: storeOf(entries), rngFor, roleOf: () => "admin" });
    await r.at("r", 1);
    expect(roles).toEqual(["admin"]);
  });

  it("rejects a sequence beyond the head", async () => {
    const r = new StateReconstructor({ app, store: storeOf(entries), rngFor });
    await expect(r.at("r", 4)).rejects.toBeInstanceOf(ReplayError);
    await expect(r.at("r", -1)).rejects.toBeInstanceOf(ReplayError);
  });

  describe("from nearest snapshot", () => {
    const more = [...entries, entry(4, 1), entry(5, 2)];

    async function snapshotAt(seq: number): Promise<Snapshot> {
      const full = await new StateReconstructor({ app, store: storeOf(more), rngFor }).at("r", seq);
      return { seq, state: full.state, stateHash: `s${seq}`, time: seq * 10 };
    }

    function snapsOf(list: readonly Snapshot[], honest = true): SnapshotStore {
      return {
        put: () => Promise.reject(new Error("read only")),
        nearest: (_room, seq) =>
          Promise.resolve(
            honest
              ? [...list].filter((s) => s.seq <= seq).sort((a, b) => b.seq - a.seq)[0]
              : list[0],
          ),
      };
    }

    function recording(base: LogStore): { store: LogStore; ranges: Array<[number, number]> } {
      const ranges: Array<[number, number]> = [];
      return {
        ranges,
        store: {
          ...base,
          read: (room, from, to) => {
            ranges.push([from, to]);
            return base.read(room, from, to);
          },
        },
      };
    }

    it("replays only entries after the snapshot and equals genesis replay", async () => {
      const { store, ranges } = recording(storeOf(more));
      const snapshots = snapsOf([await snapshotAt(2)]);
      const r = new StateReconstructor({ app, store, rngFor, snapshots });
      const genesis = new StateReconstructor({ app, store: storeOf(more), rngFor });
      for (const seq of [2, 3, 4, 5]) {
        expect(await r.at("r", seq)).toEqual(await genesis.at("r", seq));
      }
      expect(ranges).toEqual([[3, 3], [3, 4], [3, 5]]);
    });

    it("uses a snapshot at exactly the target without reading the log", async () => {
      const { store, ranges } = recording(storeOf(more));
      const snapshots = snapsOf([await snapshotAt(3)]);
      const r = new StateReconstructor({ app, store, rngFor, snapshots });
      const genesis = new StateReconstructor({ app, store: storeOf(more), rngFor });
      expect(await r.at("r", 3)).toEqual(await genesis.at("r", 3));
      expect(ranges).toEqual([]);
    });

    it("ignores a snapshot beyond the target", async () => {
      const { store, ranges } = recording(storeOf(more));
      const snapshots = snapsOf([await snapshotAt(4)], false);
      const r = new StateReconstructor({ app, store, rngFor, snapshots });
      const genesis = new StateReconstructor({ app, store: storeOf(more), rngFor });
      expect(await r.at("r", 2)).toEqual(await genesis.at("r", 2));
      expect(ranges).toEqual([[1, 2]]);
    });

    it("falls back to genesis when no snapshot exists", async () => {
      const { store, ranges } = recording(storeOf(more));
      const r = new StateReconstructor({ app, store, rngFor, snapshots: snapsOf([]) });
      const genesis = new StateReconstructor({ app, store: storeOf(more), rngFor });
      expect(await r.at("r", 5)).toEqual(await genesis.at("r", 5));
      expect(ranges).toEqual([[1, 5]]);
    });

    it("still rejects a target beyond the head", async () => {
      const snapshots = snapsOf([await snapshotAt(5)]);
      const r = new StateReconstructor({ app, store: storeOf(entries), rngFor, snapshots });
      await expect(r.at("r", 5)).rejects.toBeInstanceOf(ReplayError);
    });
  });

  it("detects a gap in the log", async () => {
    const gappy = [entry(1, 1), entry(3, 1)];
    const store: LogStore = { ...storeOf(gappy), head: () => Promise.resolve({ seq: 3 }) };
    const r = new StateReconstructor({ app, store, rngFor });
    await expect(r.at("r", 3)).rejects.toThrow(/gap/);
  });
});
