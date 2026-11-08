import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSha256 } from "@syncengine/canonical";
import type { LogEntry, SignedAction } from "@syncengine/contracts";
import { chainEntry, createHeader, hashHeader } from "@syncengine/log";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EXIT, run } from "./index.js";

const sha = createSha256();
const header = createHeader({ appId: "app", appVersion: 1, hashAlgorithm: sha });

const act = (n: number): SignedAction => ({
  action: { type: "add", payload: { n }, actionId: `a${n}`, baseSeq: n - 1, actor: "u" },
});

function entries(count: number): LogEntry[] {
  const out: LogEntry[] = [];
  let prev = hashHeader(sha, header);
  for (let i = 1; i <= count; i += 1) {
    const e = chainEntry(sha, prev, i, i * 10, act(i));
    prev = e.hash;
    out.push(e);
  }
  return out;
}

const headerLine = (h = header): string => JSON.stringify({ kind: "header", formatVersion: h.formatVersion, header: h });
const entryLine = (entry: LogEntry): string => JSON.stringify({ kind: "entry", entry });
const exportOf = (h: typeof header, list: readonly LogEntry[]): string =>
  `${[headerLine(h), ...list.map(entryLine)].join("\n")}\n`;

const APP = `export default {
  id: "sum", version: 1, actions: {},
  initialState() { return 0; },
  validate() { return { ok: true }; },
  apply(s, a) { return s + a.payload.n; },
};`;

describe("verify-cli run", () => {
  let dir = "";
  let appPath = "";
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "verify-cli-run-"));
    appPath = join(dir, "app.mjs");
    await writeFile(appPath, APP);
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  async function exec(argv: string[]): Promise<{ code: number; out: string[]; err: string[] }> {
    const out: string[] = [];
    const err: string[] = [];
    const code = await run(argv, { stdout: (t) => out.push(t), stderr: (t) => err.push(t) });
    return { code, out, err };
  }

  it("exits 0 for an intact export", async () => {
    const log = join(dir, "ok.ndjson");
    await writeFile(log, exportOf(header, entries(4)));
    const r = await exec(["--app", appPath, log]);
    expect(r).toEqual({ code: EXIT.VERIFIED, out: ["verified: log is intact"], err: [] });
  });

  it("reports seq, step and reason with exit 1 for a tampered export", async () => {
    const list = entries(4);
    const tampered = { ...list[2], time: 999 } as LogEntry;
    const log = join(dir, "bad.ndjson");
    await writeFile(log, exportOf(header, [list[0], list[1], tampered, list[3]] as LogEntry[]));
    const r = await exec(["--app", appPath, log]);
    expect(r.code).toBe(EXIT.FAILED);
    expect(r.out).toEqual([]);
    expect(r.err[0]).toMatch(/failed at seq 3 \(step [^)]+\): .+/);
  });

  it("prints JSON on stdout for --format json", async () => {
    const list = entries(3);
    const log = join(dir, "bad.json.ndjson");
    await writeFile(log, exportOf(header, [list[0], { ...list[1], time: 1 }, list[2]] as LogEntry[]));
    const r = await exec(["-f", "json", "-a", appPath, log]);
    expect(r.code).toBe(EXIT.FAILED);
    expect(JSON.parse(r.out[0] ?? "")).toMatchObject({ ok: false, failedAtSeq: 2 });
  });

  it("verifies the whole-file .json form", async () => {
    const log = join(dir, "ok.json");
    await writeFile(log, JSON.stringify({ formatVersion: header.formatVersion, header, entries: entries(3), checkpoints: [], receipts: [] }));
    const r = await exec(["--app", appPath, "--format", "json", log]);
    expect(r.code).toBe(EXIT.VERIFIED);
    expect(JSON.parse(r.out[0] ?? "")).toEqual({ ok: true });
  });

  it("refuses an unknown format version with its own exit code", async () => {
    const log = join(dir, "future.ndjson");
    await writeFile(log, exportOf({ ...header, formatVersion: "999" }, entries(2)));
    const r = await exec(["--app", appPath, log]);
    expect(r.code).toBe(EXIT.UNKNOWN_FORMAT);
    expect(r.err[0]).toContain("UNKNOWN_FORMAT");
  });

  it("exits 2 on bad arguments and unreadable inputs", async () => {
    const usage = await exec(["--app", appPath]);
    expect(usage.code).toBe(EXIT.USAGE);
    expect(usage.err.join("\n")).toContain("Usage:");
    expect((await exec(["--app", appPath, join(dir, "missing.ndjson")])).code).toBe(EXIT.USAGE);
    const log = join(dir, "ok.ndjson");
    expect((await exec(["--app", join(dir, "nope.mjs"), log])).code).toBe(EXIT.USAGE);
  });

  it("prints usage for --help with exit 0", async () => {
    const r = await exec(["--help"]);
    expect(r.code).toBe(EXIT.VERIFIED);
    expect(r.out[0]).toContain("Usage:");
  });
});
