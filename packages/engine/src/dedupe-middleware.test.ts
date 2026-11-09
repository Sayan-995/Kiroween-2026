import { ErrorCodes } from "@syncengine/contracts";
import type { LogEntry, LogStore, Outcome, SignedAction } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { Dedupe } from "./dedupe-middleware.js";
import { MiddlewareChain } from "./middleware-chain.js";

function signed(actionId: string, actor = "a"): SignedAction {
  return { action: { type: "t", payload: null, actionId, baseSeq: 0, actor } };
}

function entry(seq: number, s: SignedAction): LogEntry {
  return { seq, signedAction: s, prevHash: "p", hash: `h${seq}`, time: seq };
}

function memoryLog(initial: Record<string, LogEntry[]> = {}): LogStore & { reads: number } {
  const rooms = new Map(Object.entries(initial));
  const store = {
    reads: 0,
    async append(room: string, e: LogEntry) {
      rooms.set(room, [...(rooms.get(room) ?? []), e]);
    },
    async *read(room: string, from: number, to: number) {
      store.reads += 1;
      for (const e of rooms.get(room) ?? []) if (e.seq >= from && e.seq <= to) yield e;
    },
    async head(room: string) {
      const list = rooms.get(room) ?? [];
      const last = list[list.length - 1];
      return last === undefined ? { seq: 0 } : { seq: last.seq, hash: last.hash };
    },
  };
  return store;
}

/** Terminal that appends accepted actions to the log, counting applications. */
function setup(log: LogStore, options: { windowSize?: number; reject?: () => boolean } = {}) {
  const dedupe = new Dedupe({ log, ...(options.windowSize === undefined ? {} : { windowSize: options.windowSize }) });
  const chain = new MiddlewareChain([dedupe]);
  const counter = { applied: 0 };
  const send = (room: string, s: SignedAction) =>
    chain.run(s, { room, actor: s.action.actor, role: "member", time: 0 }, async (): Promise<Outcome> => {
      if (options.reject?.()) return { ok: false, code: ErrorCodes.RATE_LIMITED, message: "no" };
      counter.applied += 1;
      const head = await log.head(room);
      const e = entry(head.seq + 1, s);
      await log.append(room, e);
      return { ok: true, entry: e };
    });
  return { send, counter };
}

describe("Dedupe", () => {
  it("applies a resent action once and returns the original outcome", async () => {
    const { send, counter } = setup(memoryLog());
    const first = await send("r", signed("x"));
    const again = await send("r", signed("x"));
    expect(again).toBe(first);
    expect(counter.applied).toBe(1);
  });

  it("shares one result between concurrent resends", async () => {
    const { send, counter } = setup(memoryLog());
    const [a, b, c] = await Promise.all([send("r", signed("x")), send("r", signed("x")), send("r", signed("x"))]);
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(counter.applied).toBe(1);
  });

  it("scopes ids per room and per actor", async () => {
    const { send, counter } = setup(memoryLog());
    await send("r1", signed("x"));
    await send("r2", signed("x"));
    await send("r1", signed("x", "b"));
    expect(counter.applied).toBe(3);
  });

  it("recognizes actions already in the log after a restart", async () => {
    const s = signed("old");
    const log = memoryLog({ r: [entry(1, s)] });
    const { send, counter } = setup(log);
    const out = await send("r", signed("old"));
    expect(out).toMatchObject({ ok: true, entry: { seq: 1 } });
    expect(counter.applied).toBe(0);
    await send("r", signed("old"));
    expect(log.reads).toBe(1);
  });

  it("forgets ids older than the window", async () => {
    const { send, counter } = setup(memoryLog(), { windowSize: 2 });
    for (const id of ["a", "b", "c"]) await send("r", signed(id));
    await send("r", signed("c"));
    expect(counter.applied).toBe(3);
    await send("r", signed("a"));
    expect(counter.applied).toBe(4);
  });

  it("does not store rejections, so a resend is evaluated again", async () => {
    let reject = true;
    const { send, counter } = setup(memoryLog(), { reject: () => reject });
    expect(await send("r", signed("x"))).toMatchObject({ ok: false });
    reject = false;
    expect(await send("r", signed("x"))).toMatchObject({ ok: true });
    expect(counter.applied).toBe(1);
  });
});
