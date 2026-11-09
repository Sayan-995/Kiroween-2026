import { createSha256 } from "@syncengine/canonical";
import type { LogEntry, SignedAction } from "@syncengine/contracts";
import { chainEntry, createHeader, hashHeader } from "@syncengine/log";
import { describe, expect, it } from "vitest";
import { HashChainStep, VerifyPipeline } from "./index.js";
import type { VerifyContext, VerifyStep } from "./index.js";

const sha = createSha256();
const header = createHeader({ appId: "app", appVersion: 1, hashAlgorithm: sha });
const act = (n: number): SignedAction => ({
  action: { type: "t", payload: { n }, actionId: `a${n}`, baseSeq: n - 1, actor: "u" },
});

function build(count: number): LogEntry[] {
  const out: LogEntry[] = [];
  let prev = hashHeader(sha, header);
  for (let i = 1; i <= count; i += 1) {
    const e = chainEntry(sha, prev, i, i * 10, act(i));
    out.push(e);
    prev = e.hash;
  }
  return out;
}

function ctxOf(entries: readonly LogEntry[]): VerifyContext {
  return {
    header,
    hashAlgorithm: sha,
    entries: async function* () {
      for (const e of entries) yield e;
    },
  };
}

const pipeline = new VerifyPipeline([new HashChainStep()]);

describe("HashChainStep", () => {
  it("accepts an intact chain and an empty log", async () => {
    expect(await pipeline.run(ctxOf(build(5)))).toEqual({ ok: true });
    expect(await pipeline.run(ctxOf([]))).toEqual({ ok: true });
  });

  it("fails at the entry whose contents were tampered", async () => {
    const entries = build(5);
    const target = entries[2] as LogEntry;
    entries[2] = { ...target, time: target.time + 1 };
    expect(await pipeline.run(ctxOf(entries))).toMatchObject({ ok: false, failedAtSeq: 3, step: "hash-chain" });
  });

  it("fails at the entry whose stored hash was altered", async () => {
    const entries = build(4);
    const target = entries[1] as LogEntry;
    const flipped = (target.hash[0] === "0" ? "1" : "0") + target.hash.slice(1);
    entries[1] = { ...target, hash: flipped };
    expect(await pipeline.run(ctxOf(entries))).toMatchObject({ ok: false, failedAtSeq: 2 });
  });

  it("fails on a removed entry and on a wrong header", async () => {
    const entries = build(4);
    expect(await pipeline.run(ctxOf([entries[0] as LogEntry, entries[2] as LogEntry]))).toMatchObject({
      ok: false,
      failedAtSeq: 3,
    });
    const other = createHeader({ appId: "other", appVersion: 1, hashAlgorithm: sha });
    expect(await pipeline.run({ ...ctxOf(entries), header: other })).toMatchObject({ ok: false, failedAtSeq: 1 });
  });

  it("detects a change to any single character of the stored hashes", async () => {
    const entries = build(3);
    for (let i = 0; i < entries.length; i += 1) {
      const e = entries[i] as LogEntry;
      for (const field of ["hash", "prevHash"] as const) {
        const value = e[field];
        for (let c = 0; c < value.length; c += 1) {
          const tampered = entries.slice();
          const ch = value[c] === "a" ? "b" : "a";
          tampered[i] = { ...e, [field]: value.slice(0, c) + ch + value.slice(c + 1) };
          const result = await pipeline.run(ctxOf(tampered));
          expect(result).toMatchObject({ ok: false, failedAtSeq: e.seq });
        }
      }
    }
  });
});

describe("VerifyPipeline", () => {
  it("runs steps in order, stops at the first failure and names the step", async () => {
    const calls: string[] = [];
    const step = (name: string, fail: boolean): VerifyStep => ({
      name,
      run: async () => {
        calls.push(name);
        return fail ? { failedAtSeq: 7, reason: "bad" } : undefined;
      },
    });
    const p = new VerifyPipeline().add(step("a", false)).add(step("b", true)).add(step("c", false));
    expect(await p.run(ctxOf([]))).toEqual({ ok: false, failedAtSeq: 7, step: "b", reason: "bad" });
    expect(calls).toEqual(["a", "b"]);
  });

  it("streams entries lazily and stops reading after the first failure", async () => {
    const entries = build(5);
    const tampered = { ...(entries[1] as LogEntry), time: 0 };
    let pulled = 0;
    const ctx: VerifyContext = {
      header,
      hashAlgorithm: sha,
      entries: async function* () {
        for (const e of [entries[0] as LogEntry, tampered, ...entries.slice(2)]) {
          pulled += 1;
          yield e;
        }
      },
    };
    expect(await pipeline.run(ctx)).toMatchObject({ ok: false, failedAtSeq: 2 });
    expect(pulled).toBe(2);
  });
});
