import { canonicalize, createSha256, toHex } from "@syncengine/canonical";
import type { LogEntry, SignedAction } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { chainEntry, computeEntryHash, createHeader, findChainBreak, hashHeader, verifyEntryHash } from "./index.js";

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

describe("entry hash", () => {
  it("is the hash of the canonical covered fields", () => {
    const e = chainEntry(sha, "p", 1, 5, act(1));
    const expected = toHex(
      sha.digest(canonicalize({ signedAction: e.signedAction, prevHash: "p", seq: 1, time: 5 } as unknown as Parameters<typeof canonicalize>[0])),
    );
    expect(e.hash).toBe(expected);
    expect(computeEntryHash(sha, e)).toBe(expected);
  });

  it("changes when any covered field changes", () => {
    const e = chainEntry(sha, "p", 1, 5, act(1));
    expect(chainEntry(sha, "q", 1, 5, act(1)).hash).not.toBe(e.hash);
    expect(chainEntry(sha, "p", 2, 5, act(1)).hash).not.toBe(e.hash);
    expect(chainEntry(sha, "p", 1, 6, act(1)).hash).not.toBe(e.hash);
    expect(chainEntry(sha, "p", 1, 5, act(2)).hash).not.toBe(e.hash);
  });

  it("verifies stored hashes", () => {
    const e = chainEntry(sha, "p", 1, 5, act(1));
    expect(verifyEntryHash(sha, e)).toBe(true);
    expect(verifyEntryHash(sha, { ...e, time: 6 })).toBe(false);
  });
});

describe("findChainBreak", () => {
  it("links the first entry to the header hash and accepts an intact chain", () => {
    const entries = build(4);
    expect(entries[0]?.prevHash).toBe(hashHeader(sha, header));
    expect(findChainBreak(sha, header, entries)).toBeUndefined();
    expect(findChainBreak(sha, header, [])).toBeUndefined();
  });

  it("reports a tampered entry", () => {
    const entries = build(4);
    entries[2] = { ...(entries[2] as LogEntry), time: 999 };
    expect(findChainBreak(sha, header, entries)).toEqual({ index: 2, seq: 3, reason: "HASH_MISMATCH" });
  });

  it("reports a broken link and a wrong header", () => {
    const entries = build(3);
    expect(findChainBreak(sha, header, [entries[0] as LogEntry, entries[2] as LogEntry])?.reason).toBe(
      "PREV_HASH_MISMATCH",
    );
    const other = createHeader({ appId: "other", appVersion: 1, hashAlgorithm: sha });
    expect(findChainBreak(sha, other, entries)).toEqual({ index: 0, seq: 1, reason: "PREV_HASH_MISMATCH" });
  });
});
