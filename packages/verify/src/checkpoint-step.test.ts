import { createSha256, hashCanonicalHex } from "@syncengine/canonical";
import type { AppDefinition, Checkpoint, LogEntry, SeededRng, SignedAction } from "@syncengine/contracts";
import { chainEntry, createHeader, hashHeader } from "@syncengine/log";
import { describe, expect, it } from "vitest";
import { CheckpointStep, VerifyPipeline } from "./index.js";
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
  validate: () => ({ ok: true as const }),
  apply: (state: number, action: Add) => state + action.payload.n,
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

/** Correct checkpoint at `seq` for a log of running sums. */
function checkpointAt(entries: readonly LogEntry[], values: readonly number[], seq: number): Checkpoint {
  const total = values.slice(0, seq).reduce((a, b) => a + b, 0);
  return {
    seq,
    stateHash: hashCanonicalHex(sha, total),
    entryHash: seq === 0 ? hashHeader(sha, header) : (entries[seq - 1] as LogEntry).hash,
    time: seq * 10,
  };
}

function ctxOf(entries: readonly LogEntry[], checkpoints?: readonly Checkpoint[], onPull?: () => void): VerifyContext {
  return {
    header,
    hashAlgorithm: sha,
    entries: async function* () {
      for (const e of entries) {
        onPull?.();
        yield e;
      }
    },
    ...(checkpoints ? { checkpoints: () => checkpoints } : {}),
  };
}

const pipeline = new VerifyPipeline([new CheckpointStep({ app, rngFor })]);
const values = [1, 2, 3, 4];
const entries = build(values);
const good = [0, 2, 4].map((s) => checkpointAt(entries, values, s));

describe("CheckpointStep", () => {
  it("passes valid checkpoints, none, and no checkpoint source", async () => {
    expect(await pipeline.run(ctxOf(entries, good))).toEqual({ ok: true });
    expect(await pipeline.run(ctxOf(entries, []))).toEqual({ ok: true });
    expect(await pipeline.run(ctxOf(entries))).toEqual({ ok: true });
  });

  it("reports a wrong state hash at its seq", async () => {
    const bad = [good[0] as Checkpoint, { ...(good[1] as Checkpoint), stateHash: "00" }, good[2] as Checkpoint];
    expect(await pipeline.run(ctxOf(entries, bad))).toMatchObject({ ok: false, failedAtSeq: 2, step: "checkpoint" });
  });

  it("reports a wrong entry hash, reporting the first failing seq", async () => {
    const bad = [{ ...(good[1] as Checkpoint), entryHash: "00" }, { ...(good[2] as Checkpoint), stateHash: "00" }];
    expect(await pipeline.run(ctxOf(entries, bad))).toMatchObject({ ok: false, failedAtSeq: 2 });
  });

  it("reports checkpoints beyond the log, out of order, or between nothing", async () => {
    const beyond = { ...(good[2] as Checkpoint), seq: 9 };
    expect(await pipeline.run(ctxOf(entries, [beyond]))).toMatchObject({ ok: false, failedAtSeq: 9 });
    const reversed = [good[2] as Checkpoint, good[1] as Checkpoint];
    expect(await pipeline.run(ctxOf(entries, reversed))).toMatchObject({ ok: false, failedAtSeq: 2 });
  });

  it("streams: stops reading entries once all checkpoints are checked", async () => {
    let pulled = 0;
    const result = await pipeline.run(ctxOf(entries, [good[1] as Checkpoint], () => (pulled += 1)));
    expect(result).toEqual({ ok: true });
    expect(pulled).toBe(2);
  });
});
