import { createSha256 } from "@syncengine/canonical";
import type { AppDefinition, LogEntry, SeededRng, SignedAction } from "@syncengine/contracts";
import { LogReader, LogWriter, createHeader } from "@syncengine/log";
import { StateReconstructor } from "@syncengine/replay";
import { createMemoryLogStore } from "@syncengine/store";
import { verifyLog } from "@syncengine/verify";
import type { VerifyLogOptions } from "@syncengine/verify";
import { describe, expect, it } from "vitest";
import {
  AssertionFailure,
  assertReconnectConvergence,
  assertReplayEqualsLive,
  assertTamperDetectedAt,
  assertVerifies,
  tamperEntry,
} from "./log-assertions.js";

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
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true as const }),
  apply: (state: { total: number }, action: Add) => ({ total: state.total + action.payload.n }),
} as unknown as AppDefinition<{ total: number }, Add>;
const options: VerifyLogOptions<{ total: number }, Add> = { app, rngFor, hashAlgorithm: sha };

const act = (n: number): SignedAction => ({
  action: { type: "add", payload: { n }, actionId: `a${n}`, baseSeq: n - 1, actor: "u" },
});

async function build(count: number): Promise<{
  entries: LogEntry[];
  reconstructor: StateReconstructor<{ total: number }, Add>;
}> {
  const store = createMemoryLogStore();
  const writer = new LogWriter({ store, room: "r", header, hashAlgorithm: sha });
  for (let i = 1; i <= count; i += 1) await writer.append(i * 10, act(i));
  const entries: LogEntry[] = [];
  for await (const entry of new LogReader({ store, room: "r" }).all()) entries.push(entry);
  return { entries, reconstructor: new StateReconstructor({ app, store, rngFor }) };
}

const verify = (entries: readonly LogEntry[]) =>
  verifyLog(
    {
      header,
      entries: async function* () {
        for (const entry of entries) yield entry;
      },
    },
    options,
  );

describe("assertReplayEqualsLive", () => {
  it("passes when replay equals the live state", async () => {
    const { reconstructor } = await build(4);
    await assertReplayEqualsLive({ reconstructor, room: "r", live: { total: 10 }, liveSeq: 4 });
  });

  it("fails with both states when they differ", async () => {
    const { reconstructor } = await build(4);
    await expect(assertReplayEqualsLive({ reconstructor, room: "r", live: { total: 11 } })).rejects.toThrow(
      /differs from live[\s\S]*"total":11[\s\S]*"total":10/,
    );
  });

  it("fails when the replayed head is not the live sequence", async () => {
    const { reconstructor } = await build(4);
    await expect(
      assertReplayEqualsLive({ reconstructor, room: "r", live: { total: 10 }, liveSeq: 3 }),
    ).rejects.toBeInstanceOf(AssertionFailure);
  });
});

describe("assertTamperDetectedAt", () => {
  it("accepts a failure at the tampered entry", async () => {
    const { entries } = await build(5);
    assertVerifies(await verify(entries));
    assertTamperDetectedAt(await verify(tamperEntry(entries, 3)), 3, "hash-chain");
  });

  it("rejects a failure at another entry, another step, or no failure", async () => {
    const { entries } = await build(5);
    const outcome = await verify(tamperEntry(entries, 3));
    expect(() => assertTamperDetectedAt(outcome, 2)).toThrow(/at entry 2.*failed at entry 3/);
    expect(() => assertTamperDetectedAt(outcome, 3, "replay")).toThrow(/caught by step "replay"/);
    expect(() => assertTamperDetectedAt({ ok: true }, 3)).toThrow(/verification passed/);
    expect(() => assertVerifies(outcome)).toThrow(/expected the log to verify/);
  });

  it("refuses to tamper with a missing entry and leaves the input untouched", async () => {
    const { entries } = await build(2);
    const before = JSON.stringify(entries);
    expect(() => tamperEntry(entries, 9)).toThrow(AssertionFailure);
    tamperEntry(entries, 1);
    expect(JSON.stringify(entries)).toBe(before);
  });
});

describe("assertReconnectConvergence", () => {
  const head = { seq: 4, state: { a: 1, b: 2 } };

  it("passes when all replicas match, regardless of key order", () => {
    assertReconnectConvergence({
      authoritative: head,
      replicas: { alice: head, bob: { seq: 4, state: { b: 2, a: 1 } } },
    });
  });

  it("names the replica that is behind", () => {
    expect(() =>
      assertReconnectConvergence({ authoritative: head, replicas: { alice: head, bob: { seq: 3, state: head.state } } }),
    ).toThrow(/replica "bob".*entry 3, expected entry 4/);
  });

  it("names the replica whose state diverged", () => {
    expect(() =>
      assertReconnectConvergence({ authoritative: head, replicas: { carol: { seq: 4, state: { a: 1, b: 3 } } } }),
    ).toThrow(/replica "carol" did not converge at entry 4/);
  });
});
