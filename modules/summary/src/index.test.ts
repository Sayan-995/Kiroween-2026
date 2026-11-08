import type { Action, AppDefinition, LogEntry, Schema } from "@syncengine/contracts";
import { createSha256 } from "@syncengine/canonical";
import { createServer } from "@syncengine/rooms";
import { createMemoryLogStore } from "@syncengine/store";
import { FakeClock } from "@syncengine/test-kit";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  PACKAGE_NAME,
  createSummaryModule,
  renderDigest,
  summarizeEntry,
  summarizeRange,
  summarizeRoom,
  type EntrySummary,
} from "./index.js";

const entry = (seq: number, type: string, actor: string): LogEntry => ({
  seq,
  time: seq * 10,
  prevHash: "p",
  hash: "h",
  signedAction: { action: { type, payload: { n: seq }, actionId: `a${seq}`, baseSeq: seq - 1, actor } },
});

async function* stream(entries: LogEntry[]): AsyncIterable<LogEntry> {
  for (const e of entries) yield e;
}

const described = { describe: (a: Action) => `did ${a.type}` } as { describe(action: never): string };

describe("summary", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/summary");
  });

  it("uses describe when present and falls back to type and actor otherwise", () => {
    expect(summarizeEntry(described, entry(1, "add", "alice")).text).toBe("did add");
    expect(summarizeEntry({}, entry(1, "add", "alice")).text).toBe("add by alice");
  });

  it("falls back when describe throws or returns nothing useful", () => {
    const throwing = { describe: () => { throw new Error("x"); } } as { describe(action: never): string };
    const empty = { describe: () => "" } as { describe(action: never): string };
    expect(summarizeEntry(throwing, entry(1, "add", "bob")).text).toBe("add by bob");
    expect(summarizeEntry(empty, entry(1, "add", "bob")).text).toBe("add by bob");
  });

  it("digests a streamed range with sorted counts and bounded lines", async () => {
    const digest = await summarizeRange({}, stream([entry(3, "b", "zed"), entry(4, "a", "amy"), entry(5, "b", "amy")]), { maxLines: 2 });
    expect(digest).toMatchObject({
      count: 3,
      fromSeq: 3,
      toSeq: 5,
      byActor: [["amy", 2], ["zed", 1]],
      byType: [["a", 1], ["b", 2]],
      truncated: true,
    });
    expect(digest.lines).toHaveLength(2);
    expect(renderDigest(digest)).toBe("3 entries (seq 3-5)\n#3 b by zed\n#4 a by amy\n... 1 more");
  });

  it("handles an empty range", async () => {
    const digest = await summarizeRange({}, stream([]));
    expect(digest).toMatchObject({ count: 0, fromSeq: 0, toSeq: 0, truncated: false });
    expect(renderDigest(digest)).toBe("no entries");
  });

  it("property: counts add up, output is deterministic and input is not mutated", async () => {
    const entries = fc.array(
      fc.record({ type: fc.constantFrom("a", "b", "c"), actor: fc.constantFrom("x", "y", "z") }),
      { maxLength: 30 },
    );
    await fc.assert(
      fc.asyncProperty(entries, fc.nat(10), async (specs, maxLines) => {
        const log = specs.map((s, i) => entry(i + 1, s.type, s.actor));
        const before = JSON.stringify(log);
        const d1 = await summarizeRange(described, stream(log), { maxLines });
        const d2 = await summarizeRange(described, stream(log), { maxLines });
        expect(d1).toEqual(d2);
        expect(JSON.stringify(log)).toBe(before);
        expect(d1.count).toBe(log.length);
        expect(d1.byActor.reduce((n, [, c]) => n + c, 0)).toBe(log.length);
        expect(d1.byType.reduce((n, [, c]) => n + c, 0)).toBe(log.length);
        expect(d1.lines.length).toBe(Math.min(maxLines, log.length));
        expect(d1.truncated).toBe(log.length > maxLines);
      }),
      { numRuns: 50 },
    );
  });
});

interface State {
  total: number;
}
interface Act {
  type: "add";
  payload: number;
}
const schema: Schema = { safeParse: () => ({ success: true }) };
const app: AppDefinition<State, Act> = {
  id: "summary-e2e",
  version: 1,
  actions: { add: { schema, policy: "strict", paths: () => ["/total"] } },
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
  describe: (a) => `added ${a.payload}`,
};
const inc = (id: string, baseSeq: number): Action => ({ type: "add", payload: 2, actionId: id, baseSeq, actor: "alice" });

describe("summary through a real server", () => {
  it("summarizes the stored log and the hook sees each committed entry", async () => {
    const store = createMemoryLogStore();
    const seen: EntrySummary[] = [];
    const server = createServer(app)
      .clock(new FakeClock(1_000))
      .store(store)
      .hashAlgorithm(createSha256())
      .module(createSummaryModule(app, (_room, s) => void seen.push(s)))
      .build();
    await server.join("r", "alice");
    for (let i = 0; i < 3; i++) await server.submit("r", { action: inc(`a${i}`, i) });
    for (let i = 0; i < 100 && seen.length < 3; i++) await new Promise<void>((r) => setImmediate(r));
    await server.close();

    expect(seen.map((s) => s.text)).toEqual(["added 2", "added 2", "added 2"]);
    const digest = await summarizeRoom(app, store, "r", 1, 3);
    expect(digest).toMatchObject({ count: 3, byActor: [["alice", 3]], byType: [["add", 3]] });
    expect(digest.lines.map((l) => l.text)).toEqual(["added 2", "added 2", "added 2"]);
  });
});
