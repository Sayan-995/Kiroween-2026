import { createSha256 } from "@syncengine/canonical";
import type { AppDefinition, LogEntry, SeededRng, SignedAction } from "@syncengine/contracts";
import { chainEntry, createHeader, hashHeader } from "@syncengine/log";
import { describe, expect, it } from "vitest";
import { ReplayStep, VerifyPipeline } from "./index.js";
import type { VerifyContext } from "./index.js";

interface Add {
  readonly payload: { readonly n: number };
}

const sha = createSha256();
const header = createHeader({ appId: "app", appVersion: 1, hashAlgorithm: sha });
const rngFor = (): SeededRng => ({ nextInt: () => 0 });

const app = {
  id: "sum",
  version: 1,
  actions: {},
  initialState: () => 0,
  validate: (state: number, action: Add) =>
    state + action.payload.n < 0 ? { ok: false as const, message: "negative total" } : { ok: true as const },
  apply: (state: number, action: Add) => {
    if (action.payload.n === 99) throw new Error("boom");
    return state + action.payload.n;
  },
} as unknown as AppDefinition<number, Add>;

const act = (i: number, n: number): SignedAction => ({
  action: { type: "add", payload: { n }, actionId: `a${i}`, baseSeq: i - 1, actor: "u" },
});

function build(values: readonly number[]): LogEntry[] {
  const out: LogEntry[] = [];
  let prev = hashHeader(sha, header);
  values.forEach((n, i) => {
    const e = chainEntry(sha, prev, i + 1, (i + 1) * 10, act(i + 1, n));
    out.push(e);
    prev = e.hash;
  });
  return out;
}

function ctxOf(entries: readonly LogEntry[], onPull?: () => void): VerifyContext {
  return {
    header,
    hashAlgorithm: sha,
    entries: async function* () {
      for (const e of entries) {
        onPull?.();
        yield e;
      }
    },
  };
}

const pipeline = new VerifyPipeline([new ReplayStep({ app, rngFor })]);

describe("ReplayStep", () => {
  it("passes a valid log and an empty log", async () => {
    expect(await pipeline.run(ctxOf(build([1, 2, -3])))).toEqual({ ok: true });
    expect(await pipeline.run(ctxOf([]))).toEqual({ ok: true });
  });

  it("reports the first entry whose action validate rejects", async () => {
    const result = await pipeline.run(ctxOf(build([1, -5, -9])));
    expect(result).toMatchObject({ ok: false, failedAtSeq: 2, step: "replay" });
  });

  it("reports the first entry whose apply throws", async () => {
    const result = await pipeline.run(ctxOf(build([1, 99, 99])));
    expect(result).toMatchObject({ ok: false, failedAtSeq: 2, reason: "replay threw: boom" });
  });

  it("reports a gap in sequence numbers", async () => {
    const entries = build([1, 1, 1]);
    const result = await pipeline.run(ctxOf([entries[0] as LogEntry, entries[2] as LogEntry]));
    expect(result).toMatchObject({ ok: false, failedAtSeq: 3 });
  });

  it("streams: stops reading at the first failure", async () => {
    let pulled = 0;
    const result = await pipeline.run(ctxOf(build([1, -5, 1, 1, 1]), () => (pulled += 1)));
    expect(result).toMatchObject({ ok: false, failedAtSeq: 2 });
    expect(pulled).toBe(2);
  });
});
