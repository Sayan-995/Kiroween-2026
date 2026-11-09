import { createSha256 } from "@syncengine/canonical";
import { ErrorCodes } from "@syncengine/contracts";
import type {
  AppDefinition,
  Clock,
  Head,
  LogEntry,
  LogStore,
  RoomId,
  Schema,
  SignedAction,
} from "@syncengine/contracts";
import { LogWriter, createHeader, findChainBreak } from "@syncengine/log";
import { describe, expect, it } from "vitest";
import { AppendStep, RoomCommit } from "./append-step.js";
import { MiddlewareChain } from "./middleware-chain.js";
import { PermissionCheck } from "./permission-middleware.js";
import { RateLimit } from "./rate-limit-middleware.js";
import { ShapeValidation } from "./shape-middleware.js";

const sha = createSha256();
const header = createHeader({ appId: "t", appVersion: 1, hashAlgorithm: sha });

interface State {
  count: number;
}
interface Act {
  type: string;
  payload: number;
}

function memoryLog(failAppends = 0): LogStore & { entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  let failures = failAppends;
  return {
    entries,
    async append(_room: RoomId, entry: LogEntry) {
      if (failures > 0) {
        failures -= 1;
        throw new Error("disk full");
      }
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

const app: AppDefinition<State, Act> = {
  id: "t",
  version: 1,
  actions: {},
  initialState: () => ({ count: 0 }),
  validate: (_s, a) => (a.payload < 0 ? { ok: false, message: "negative" } : { ok: true }),
  apply: (s, a) => ({ count: s.count + a.payload }),
};

const numberSchema: Schema = {
  safeParse: (v) => (typeof v === "number" ? { success: true } : { success: false, message: "number" }),
};

function signed(id: string, payload: unknown = 1, type = "add"): SignedAction {
  return { action: { type, payload, actionId: id, baseSeq: 0, actor: "u" } };
}

function setup(store: LogStore & { entries: LogEntry[] }, clock: Clock) {
  const writer = new LogWriter({ store, room: "r", header, hashAlgorithm: sha });
  const commit = new RoomCommit<State, Act>({
    room: "r",
    app,
    store,
    append: new AppendStep({ writer, clock }),
    initial: { count: 0 },
    rngFor: () => ({ nextInt: () => 0 }),
  });
  const chain = new MiddlewareChain([
    new ShapeValidation({ add: { schema: numberSchema } }),
    new RateLimit({ capacity: 100, refillTokens: 1, refillInterval: 1_000 }),
    new PermissionCheck({ member: ["add"], viewer: [] }),
  ]);
  const send = (s: SignedAction, role = "member") =>
    chain.run(s, { room: "r", actor: "u", role, time: clock.now() }, commit.run);
  return { commit, send };
}

describe("append step", () => {
  it("appends a chained entry with injected time and returns entry and new state", async () => {
    const store = memoryLog();
    const { commit, send } = setup(store, { now: () => 42 });
    const first = await send(signed("a1", 2));
    const second = await send(signed("a2", 3));

    expect(first).toMatchObject({ ok: true, entry: { seq: 1, time: 42 }, state: { count: 2 } });
    expect(second).toMatchObject({ ok: true, entry: { seq: 2, time: 42 }, state: { count: 5 } });
    expect(commit.state).toEqual({ count: 5 });
    expect(findChainBreak(sha, header, store.entries)).toBeUndefined();
  });

  it("does not advance state when the append fails, and recovers on retry", async () => {
    const store = memoryLog(1);
    const { commit, send } = setup(store, { now: () => 1 });
    await expect(send(signed("a1", 4))).rejects.toThrow("disk full");
    expect(commit.state).toEqual({ count: 0 });
    expect(store.entries).toHaveLength(0);

    expect(await send(signed("a1", 4))).toMatchObject({ ok: true, state: { count: 4 } });
    expect(store.entries).toHaveLength(1);
  });

  it("never logs rejections of any kind (AC-6)", async () => {
    const store = memoryLog();
    const { commit, send } = setup(store, { now: () => 1 });
    await send(signed("ok", 1));
    const headBefore = await store.head("r");

    const shape = await send(signed("s", "not a number"));
    const permission = await send(signed("p", 1), "viewer");
    const invalid = await send(signed("i", -1));
    expect(shape).toMatchObject({ ok: false, code: ErrorCodes.INVALID_SHAPE });
    expect(permission).toMatchObject({ ok: false, code: ErrorCodes.FORBIDDEN });
    expect(invalid).toMatchObject({ ok: false, code: ErrorCodes.INVALID });

    expect(await store.head("r")).toEqual(headBefore);
    expect(store.entries).toHaveLength(1);
    expect(commit.state).toEqual({ count: 1 });
  });

  it("reports before and after state for accepted entries only", async () => {
    const store = memoryLog();
    const writer = new LogWriter({ store, room: "r", header, hashAlgorithm: sha });
    const seen: string[] = [];
    const commit = new RoomCommit<State, Act>({
      room: "r",
      app,
      store,
      append: new AppendStep({ writer, clock: { now: () => 1 } }),
      initial: { count: 0 },
      rngFor: () => ({ nextInt: () => 0 }),
      onCommitted: (e, before, after) => void seen.push(`${e.seq}:${before.count}>${after.count}`),
    });
    const ctx = { room: "r", actor: "u", role: "member", time: 1 };
    await commit.run(signed("a1", 2), ctx);
    await commit.run(signed("a2", -1), ctx);
    await commit.run(signed("a3", 3), ctx);
    expect(seen).toEqual(["1:0>2", "2:2>5"]);
  });
  it("never logs a rate-limited action (AC-6)", async () => {
    const store = memoryLog();
    const writer = new LogWriter({ store, room: "r", header, hashAlgorithm: sha });
    const commit = new RoomCommit<State, Act>({
      room: "r",
      app,
      store,
      append: new AppendStep({ writer, clock: { now: () => 1 } }),
      initial: { count: 0 },
      rngFor: () => ({ nextInt: () => 0 }),
    });
    const chain = new MiddlewareChain([new RateLimit({ capacity: 1, refillTokens: 1, refillInterval: 1_000 })]);
    const ctx = { room: "r", actor: "u", role: "member", time: 1 };
    await chain.run(signed("a1"), ctx, commit.run);
    const headBefore = await store.head("r");

    const limited = await chain.run(signed("a2"), ctx, commit.run);
    expect(limited).toMatchObject({ ok: false, code: ErrorCodes.RATE_LIMITED });
    expect(await store.head("r")).toEqual(headBefore);
    expect(store.entries).toHaveLength(1);
  });
});
