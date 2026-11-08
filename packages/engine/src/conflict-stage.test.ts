import { createSha256 } from "@syncengine/canonical";
import { ErrorCodes } from "@syncengine/contracts";
import type {
  AppDefinition,
  ChangeLookup,
  ConflictFailure,
  ConflictResolverPort,
  Context,
  Head,
  LogEntry,
  LogStore,
  RoomId,
  SignedAction,
} from "@syncengine/contracts";
import { LogWriter, createHeader } from "@syncengine/log";
import { describe, expect, it } from "vitest";
import { AppendStep, RoomCommit } from "./append-step.js";

const sha = createSha256();
const header = createHeader({ appId: "t", appVersion: 1, hashAlgorithm: sha });

interface State {
  count: number;
}
interface Act {
  type: string;
  payload: number;
}

function memoryLog(): LogStore & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  return {
    entries,
    async append(_room: RoomId, entry: LogEntry) {
      entries.push(entry);
    },
    async *read(_room: RoomId, from: number, to: number) {
      for (const e of entries) if (e.seq >= from && e.seq <= to) yield e;
    },
    async head(): Promise<Head> {
      const last = entries.at(-1);
      return last ? { seq: last.seq, hash: last.hash } : { seq: 0 };
    },
  };
}

const seen: Context[] = [];
const app: AppDefinition<State, Act> = {
  id: "t",
  version: 1,
  actions: {
    strict: { schema: { safeParse: () => ({ success: true }) }, policy: "strict", paths: () => ["/n"] },
    custom: { schema: { safeParse: () => ({ success: true }) }, policy: "custom", paths: () => ["/n"] },
  },
  initialState: () => ({ count: 0 }),
  validate: (_s, _a, ctx) => {
    seen.push(ctx);
    return { ok: true };
  },
  apply: (s, a) => ({ count: s.count + a.payload }),
};

/** Every path counts as changed at seq 1 once the log has an entry. */
const changesFor = (store: { entries: LogEntry[] }): ChangeLookup => ({
  lastChange: () => undefined,
  history: () => [],
  changedSince: (paths, since) =>
    since >= 1 || store.entries.length === 0
      ? []
      : [...paths].map((path) => ({ path, change: { seq: 1, actionId: "x", actor: "u" } })),
});

const calls: Array<string | undefined> = [];
const resolver: ConflictResolverPort = {
  resolve(policy, query) {
    calls.push(policy);
    const changed = query.changes.changedSince(query.paths, query.baseSeq);
    if (changed.length === 0 || policy === undefined) return { kind: "proceed" };
    if (policy === "custom") {
      return { kind: "proceedWithConflict", conflict: { winningSeq: 1, paths: ["/n"] } };
    }
    const failure = new Error("conflict") as Error & { rejection: unknown };
    failure.rejection = { ok: false, code: ErrorCodes.CONFLICT, message: "lost", winningSeq: 1 };
    throw failure as ConflictFailure;
  },
};

function build(store: LogStore & { entries: LogEntry[] }) {
  const changes = changesFor(store);
  const writer = new LogWriter({ store, room: "r", header, hashAlgorithm: sha });
  return new RoomCommit<State, Act>({
    room: "r",
    app,
    store,
    append: new AppendStep({ writer, clock: { now: () => 1 } }),
    initial: { count: 0 },
    rngFor: () => ({ nextInt: () => 0 }),
    conflict: { resolver, changes },
  });
}

const signed = (id: string, type: string, baseSeq: number): SignedAction => ({
  action: { type, payload: 1, actionId: id, baseSeq, actor: "u" },
});
const mctx = { room: "r", actor: "u", role: "member", time: 1 };

describe("conflict stage in the accept path", () => {
  it("rejects a strict conflict with the winning seq and logs nothing (R9, AC-6)", async () => {
    const store = memoryLog();
    const commit = build(store);
    expect(await commit.run(signed("a", "strict", 0), mctx)).toMatchObject({ ok: true });
    const headBefore = await store.head("r");

    const lost = await commit.run(signed("b", "strict", 0), mctx);
    expect(lost).toMatchObject({ ok: false, code: ErrorCodes.CONFLICT, winningSeq: 1 });
    expect(await store.head("r")).toEqual(headBefore);
    expect(commit.state).toEqual({ count: 1 });
  });

  it("accepts an action built on the latest seq", async () => {
    const commit = build(memoryLog());
    await commit.run(signed("a", "strict", 0), mctx);
    expect(await commit.run(signed("b", "strict", 1), mctx)).toMatchObject({ ok: true });
  });

  it("passes ctx.conflict to the rules for a custom policy only", async () => {
    seen.length = 0;
    const commit = build(memoryLog());
    await commit.run(signed("a", "custom", 0), mctx);
    await commit.run(signed("b", "custom", 0), mctx);
    expect(seen[0]?.conflict).toBeUndefined();
    expect(seen[1]?.conflict).toEqual({ winningSeq: 1, paths: ["/n"] });
  });

  it("hands the resolver the declared policy and propagates other errors", async () => {
    calls.length = 0;
    const commit = build(memoryLog());
    await commit.run(signed("a", "strict", 0), mctx);
    await commit.run(signed("b", "unknown", 0), mctx);
    expect(calls).toEqual(["strict", undefined]);

    const boom = new RoomCommit<State, Act>({
      room: "r",
      app,
      store: memoryLog(),
      append: new AppendStep({
        writer: new LogWriter({ store: memoryLog(), room: "r", header, hashAlgorithm: sha }),
        clock: { now: () => 1 },
      }),
      initial: { count: 0 },
      rngFor: () => ({ nextInt: () => 0 }),
      conflict: {
        changes: changesFor({ entries: [] }),
        resolver: {
          resolve: () => {
            throw new Error("unknown policy");
          },
        },
      },
    });
    await expect(boom.run(signed("c", "strict", 0), mctx)).rejects.toThrow("unknown policy");
  });
});
