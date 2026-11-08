import { createSha256 } from "@syncengine/canonical";
import type { AppDefinition, LogEntry, SeededRng, SignedAction } from "@syncengine/contracts";
import { chainEntry, createHeader, hashHeader } from "@syncengine/log";
import { describe, expect, it } from "vitest";
import { verifyExportFile, verifyExportLines, verifyLog } from "./index.js";
import type { VerifyLogOptions, VerifyStep } from "./index.js";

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
const options: VerifyLogOptions<number, Add> = { app, rngFor, hashAlgorithm: sha };

const act = (n: number): SignedAction => ({
  action: { type: "add", payload: { n }, actionId: `a${n}`, baseSeq: n - 1, actor: "u" },
});

/** Lazily produces a valid chain of `count` entries, counting how many were produced. */
function* chain(count: number, produced?: { n: number }): Generator<LogEntry> {
  let prev = hashHeader(sha, header);
  for (let i = 1; i <= count; i += 1) {
    const e = chainEntry(sha, prev, i, i * 10, act(i));
    prev = e.hash;
    if (produced) produced.n += 1;
    yield e;
  }
}

const headerLine = (h = header): string => JSON.stringify({ kind: "header", formatVersion: h.formatVersion, header: h });
const entryLine = (entry: LogEntry): string => JSON.stringify({ kind: "entry", entry });

function* linesOf(entries: Iterable<LogEntry>): Generator<string> {
  yield headerLine();
  for (const e of entries) yield entryLine(e);
}

describe("verifyExportLines", () => {
  it("accepts an intact export", async () => {
    expect(await verifyExportLines(() => linesOf(chain(5)), options)).toEqual({ ok: true });
  });

  it("refuses an unknown format version without reading any entry", async () => {
    const future = { ...header, formatVersion: "999" };
    let pulled = 0;
    const open = (): Generator<string> =>
      (function* () {
        yield headerLine(future);
        for (const e of chain(3)) {
          pulled += 1;
          yield entryLine(e);
        }
      })();
    const out = await verifyExportLines(open, options);
    expect(out).toMatchObject({ ok: false, code: "UNKNOWN_FORMAT" });
    expect(pulled).toBe(0);
  });

  it("fails at the entry where any single character of that entry was changed", async () => {
    const entries = [...chain(4)];
    const lines = [...linesOf(entries)];
    const original = lines[2] as string;
    for (let c = 0; c < original.length; c += 1) {
      const ch = original[c] === "x" ? "y" : "x";
      const mutated = original.slice(0, c) + ch + original.slice(c + 1);
      const tampered = lines.slice();
      tampered[2] = mutated;
      const out = await verifyExportLines(() => tampered, options);
      expect(out.ok).toBe(false);
      if ("failedAtSeq" in out) {
        const parsed = JSON.parse(mutated) as { entry: { seq: number } };
        expect(out.failedAtSeq).toBe(parsed.entry.seq);
      } else {
        expect(out).toMatchObject({ code: "MALFORMED_INPUT" });
      }
    }
  });

  it("streams a large log lazily and stops reading at the first failure", async () => {
    const produced = { n: 0 };
    const bad = (function* (): Generator<LogEntry> {
      for (const e of chain(1_000_000, produced)) yield e.seq === 3 ? { ...e, time: 0 } : e;
    })();
    const out = await verifyExportLines(() => linesOf(bad), options);
    expect(out).toMatchObject({ ok: false, failedAtSeq: 3, step: "hash-chain" });
    expect(produced.n).toBeLessThan(10);
    expect(await verifyExportLines(() => linesOf(chain(3000)), options)).toEqual({ ok: true });
  });
});

describe("verifyExportFile", () => {
  it("verifies the file form and refuses an unknown version", async () => {
    const file = { formatVersion: header.formatVersion, header, entries: [...chain(3)], checkpoints: [], receipts: [] };
    expect(await verifyExportFile(file, options)).toEqual({ ok: true });
    const future = { ...file, formatVersion: "999", header: { ...header, formatVersion: "999" } };
    expect(await verifyExportFile(future, options)).toMatchObject({ ok: false, code: "UNKNOWN_FORMAT" });
  });
});

describe("verifyLog module steps", () => {
  const source = (entries: readonly LogEntry[]) => ({
    header,
    entries: async function* () {
      for (const e of entries) yield e;
    },
  });

  it("runs module steps after the built-ins and names a failing module step", async () => {
    const calls: string[] = [];
    const module = (name: string, fail: boolean): VerifyStep => ({
      name,
      run: async () => {
        calls.push(name);
        return fail ? { failedAtSeq: 2, reason: "module says no" } : undefined;
      },
    });
    const out = await verifyLog(source([...chain(3)]), { ...options, steps: [module("m1", false), module("m2", true)] });
    expect(out).toEqual({ ok: false, failedAtSeq: 2, step: "m2", reason: "module says no" });
    expect(calls).toEqual(["m1", "m2"]);
  });

  it("does not run module steps when a built-in step fails", async () => {
    const entries = [...chain(3)];
    entries[1] = { ...(entries[1] as LogEntry), time: 1 };
    let ran = false;
    const step: VerifyStep = {
      name: "m",
      run: async () => {
        ran = true;
        return undefined;
      },
    };
    const out = await verifyLog(source(entries), { ...options, steps: [step] });
    expect(out).toMatchObject({ ok: false, failedAtSeq: 2, step: "hash-chain" });
    expect(ran).toBe(false);
  });
});
