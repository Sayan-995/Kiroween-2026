import type { LifecycleHook, LogEntry } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { HookDispatcher } from "./hook-dispatcher.js";

function entry(seq: number): LogEntry {
  return {
    seq,
    signedAction: { action: { type: "t", payload: null, actionId: `a${seq}`, baseSeq: 0, actor: "a" } },
    prevHash: "p",
    hash: `h${seq}`,
    time: seq,
  };
}

describe("HookDispatcher", () => {
  it("returns before any hook runs", async () => {
    const seen: number[] = [];
    const d = new HookDispatcher([{ onEntry: (_r, e) => void seen.push(e.seq) }], () => {});
    d.entry("r", entry(1));
    expect(seen).toEqual([]);
    await d.idle();
    expect(seen).toEqual([1]);
  });

  it("keeps per-hook order even when a hook is async and slow", async () => {
    const seen: number[] = [];
    const slow: LifecycleHook = {
      async onEntry(_r, e) {
        if (e.seq === 1) await new Promise((res) => setTimeout(res, 20));
        seen.push(e.seq);
      },
    };
    const d = new HookDispatcher([slow], () => {});
    d.entry("r", entry(1));
    d.entry("r", entry(2));
    await d.idle();
    expect(seen).toEqual([1, 2]);
  });

  it("a slow hook does not delay another hook", async () => {
    const fast: number[] = [];
    let release!: () => void;
    const gate = new Promise<void>((res) => (release = res));
    const d = new HookDispatcher(
      [{ onEntry: () => gate }, { onEntry: (_r, e) => void fast.push(e.seq) }],
      () => {},
    );
    d.entry("r", entry(1));
    await new Promise((res) => setTimeout(res, 5));
    expect(fast).toEqual([1]);
    release();
    await d.idle();
  });

  it("routes sync and async throws to the sink and keeps going", async () => {
    const errors: string[] = [];
    const seen: number[] = [];
    const d = new HookDispatcher(
      [
        {
          onEntry() {
            throw new Error("sync");
          },
        },
        { onEntry: async () => Promise.reject(new Error("async")) },
        { onEntry: (_r, e) => void seen.push(e.seq), onClose: () => void seen.push(-1) },
      ],
      (e, info) => {
        errors.push(`${info.hook}:${info.event}:${(e as Error).message}`);
        throw new Error("sink fails");
      },
    );
    expect(() => d.entry("r", entry(1))).not.toThrow();
    d.entry("r", entry(2));
    d.close("r");
    await d.idle();
    expect([...errors].sort()).toEqual([
      "0:onEntry:sync",
      "0:onEntry:sync",
      "1:onEntry:async",
      "1:onEntry:async",
    ]);
    expect(seen).toEqual([1, 2, -1]);
  });

  it("delivers checkpoints and tolerates missing callbacks", async () => {
    const cps: number[] = [];
    const d = new HookDispatcher(
      [{}, { onCheckpoint: (_r, c) => void cps.push(c.seq) }],
      () => {},
    );
    d.checkpoint("r", { seq: 5, stateHash: "s", lastHash: "h" } as never);
    await d.idle();
    expect(cps).toEqual([5]);
  });

  it("keeps state per instance", async () => {
    const a: number[] = [];
    const b: number[] = [];
    const da = new HookDispatcher([{ onEntry: (_r, e) => void a.push(e.seq) }], () => {});
    const db = new HookDispatcher([{ onEntry: (_r, e) => void b.push(e.seq) }], () => {});
    da.entry("r", entry(1));
    await Promise.all([da.idle(), db.idle()]);
    expect(a).toEqual([1]);
    expect(b).toEqual([]);
  });
});
