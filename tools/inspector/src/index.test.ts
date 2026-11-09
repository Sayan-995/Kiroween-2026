import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSha256 } from "@syncengine/canonical";
import type { LogEntry, LogStore, RoomId, SignedAction } from "@syncengine/contracts";
import { LogReader, LogWriter, createHeader, exportLog, exportLogLines } from "@syncengine/log";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { InspectorError, PACKAGE_NAME, openLog } from "./index.js";

const sha = createSha256();
const header = createHeader({ appId: "app", appVersion: 1, hashAlgorithm: sha });
const act = (n: number): SignedAction => ({
  action: { type: n % 2 ? "inc" : "dec", payload: { n }, actionId: `a${n}`, baseSeq: n - 1, actor: "u" },
});

async function reader(count: number): Promise<LogReader> {
  const rooms = new Map<RoomId, LogEntry[]>();
  const store: LogStore = {
    async append(room, entry) {
      rooms.set(room, [...(rooms.get(room) ?? []), entry]);
    },
    async *read(room, from, to) {
      for (const e of rooms.get(room) ?? []) if (e.seq >= from && e.seq <= to) yield e;
    },
    async head(room) {
      const last = (rooms.get(room) ?? []).at(-1);
      return last ? { seq: last.seq, hash: last.hash } : { seq: 0 };
    },
  };
  const writer = new LogWriter({ store, room: "r", header, hashAlgorithm: sha });
  for (let i = 1; i <= count; i++) await writer.append(i * 10, act(i));
  return new LogReader({ store, room: "r" });
}

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const v of it) out.push(v);
  return out;
}

let dir = "";
let ndjson = "";
let json = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "inspector-"));
  const r = await reader(5);
  ndjson = join(dir, "log.ndjson");
  json = join(dir, "log.json");
  await writeFile(ndjson, (await collect(exportLogLines({ reader: r, header }))).join("\n"));
  await writeFile(json, JSON.stringify(await exportLog({ reader: r, header })));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("inspector", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/inspector");
  });

  it.each([["ndjson"], ["json"]])("lists, ranges and tails a %s export", async (form) => {
    const log = await openLog(form === "json" ? json : ndjson);
    expect(log.header).toEqual(header);
    expect((await collect(log.entries())).map((r) => r.seq)).toEqual([1, 2, 3, 4, 5]);
    expect((await collect(log.entries({ from: 2, to: 3 }))).map((r) => r.seq)).toEqual([2, 3]);
    expect((await log.tail(2)).map((r) => [r.seq, r.time, r.type])).toEqual([
      [4, 40, "dec"],
      [5, 50, "inc"],
    ]);
    expect(await log.tail(0)).toEqual([]);
    expect(await log.tail(99)).toHaveLength(5);
  });

  it("describes entries through the app when it can, else uses the type", async () => {
    const withApp = await openLog(ndjson, { app: { describe: (a) => `do ${(a as { type: string }).type}` } });
    expect((await withApp.tail(1))[0]?.description).toBe("do inc");
    const throwing = await openLog(ndjson, {
      app: {
        describe: () => {
          throw new Error("boom");
        },
      },
    });
    expect((await throwing.tail(1))[0]?.description).toBe("inc");
  });

  it("rejects bad ranges and unreadable files with defined errors", async () => {
    const log = await openLog(ndjson);
    await expect(collect(log.entries({ from: 4, to: 2 }))).rejects.toMatchObject({ code: "BAD_RANGE" });
    await expect(log.tail(-1)).rejects.toBeInstanceOf(InspectorError);
    await expect(openLog(join(dir, "missing.ndjson"))).rejects.toMatchObject({ code: "LOG_UNREADABLE" });
  });

  it("refuses an unknown format version", async () => {
    const bad = join(dir, "bad.json");
    const file = JSON.parse(await (await import("node:fs/promises")).readFile(json, "utf8")) as Record<string, unknown>;
    await writeFile(bad, JSON.stringify({ ...file, formatVersion: "999" }));
    await expect(openLog(bad)).rejects.toMatchObject({ code: "UNSUPPORTED_FORMAT_VERSION" });
  });
});
