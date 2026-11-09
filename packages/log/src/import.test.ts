import { createSha256 } from "@syncengine/canonical";
import type { Checkpoint, LogEntry, LogStore, Receipt, RoomId, SignedAction } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { ImportError, LogReader, LogWriter, createHeader, exportLog, exportLogLines, importLogFile, importLogLines } from "./index.js";

const sha = createSha256();
const header = createHeader({ appId: "app", appVersion: 1, hashAlgorithm: sha });
const act = (n: number): SignedAction => ({
  action: { type: "t", payload: { n }, actionId: `a${n}`, baseSeq: n - 1, actor: "u" },
});
const checkpoint: Checkpoint = { seq: 2, stateHash: "aa", entryHash: "bb", time: 20 };
const receipt: Receipt = { seq: 2, digest: "cc", anchor: "test", proof: { ok: true } };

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

async function* asLines(lines: string[]): AsyncGenerator<string> {
  for (const l of lines) yield l;
}

describe("importLogFile", () => {
  it("round-trips an exported file", async () => {
    const file = await exportLog({ reader: await reader(3), header, checkpoints: [checkpoint], receipts: [receipt] });
    const imported = importLogFile(JSON.parse(JSON.stringify(file)));
    expect(imported.header).toEqual(header);
    const recs = await collect(imported.records);
    expect(recs.map((r) => r.kind)).toEqual(["entry", "entry", "entry", "checkpoint", "receipt"]);
  });

  it("refuses an unknown format version before touching entries (AC-2)", async () => {
    const file = await exportLog({ reader: await reader(2), header });
    const bad = { ...file, formatVersion: "999", header: { ...file.header, formatVersion: "999" } };
    expect(() => importLogFile(bad)).toThrowError(expect.objectContaining({ code: "UNSUPPORTED_FORMAT_VERSION" }));
  });

  it("refuses a header whose version differs from the file version", async () => {
    const file = await exportLog({ reader: await reader(1), header });
    expect(() => importLogFile({ ...file, header: { ...file.header, formatVersion: "999" } })).toThrowError(
      expect.objectContaining({ code: "UNSUPPORTED_FORMAT_VERSION" }),
    );
  });

  it("rejects non-object input and malformed headers", () => {
    expect(() => importLogFile(null)).toThrowError(expect.objectContaining({ code: "MALFORMED_INPUT" }));
    expect(() => importLogFile({ formatVersion: header.formatVersion, header: { ...header, appId: "" } })).toThrow(ImportError);
  });

  it("rejects entries that do not ascend", async () => {
    const file = await exportLog({ reader: await reader(2), header });
    const bad = { ...file, entries: [file.entries[1], file.entries[0]] };
    await expect(collect(importLogFile(bad).records)).rejects.toMatchObject({ code: "SEQ_NOT_ASCENDING" });
  });
});

describe("importLogLines", () => {
  it("round-trips the line stream", async () => {
    const opts = { reader: await reader(3), header, checkpoints: [checkpoint], receipts: [receipt] };
    const lines = await collect(exportLogLines(opts));
    const imported = await importLogLines(asLines(lines));
    expect(imported.header).toEqual(header);
    const recs = await collect(imported.records);
    expect(recs.map((r) => r.kind)).toEqual(["entry", "entry", "entry", "checkpoint", "receipt"]);
  });

  it("refuses an unknown format version after reading only the first line (AC-2)", async () => {
    let pulled = 0;
    async function* source(): AsyncGenerator<string> {
      pulled++;
      yield JSON.stringify({ kind: "header", formatVersion: "999", header: { ...header, formatVersion: "999" } });
      pulled++;
      yield "not json";
    }
    await expect(importLogLines(source())).rejects.toMatchObject({ code: "UNSUPPORTED_FORMAT_VERSION" });
    expect(pulled).toBe(1);
  });

  it("requires the header first", async () => {
    const lines = await collect(exportLogLines({ reader: await reader(1), header }));
    await expect(importLogLines(asLines([lines[1] as string, lines[0] as string]))).rejects.toMatchObject({
      code: "MISSING_HEADER",
    });
    await expect(importLogLines(asLines([]))).rejects.toMatchObject({ code: "MISSING_HEADER" });
  });

  it("rejects malformed lines, unknown kinds and a repeated header", async () => {
    const lines = await collect(exportLogLines({ reader: await reader(1), header }));
    const head = lines[0] as string;
    const run = async (extra: string) => collect((await importLogLines([head, extra])).records);
    await expect(run("{oops")).rejects.toMatchObject({ code: "MALFORMED_INPUT" });
    await expect(run('{"kind":"mystery"}')).rejects.toMatchObject({ code: "UNKNOWN_RECORD_KIND" });
    await expect(run(head)).rejects.toMatchObject({ code: "MALFORMED_INPUT" });
  });

  it("streams records lazily", async () => {
    const lines = await collect(exportLogLines({ reader: await reader(2), header }));
    const imported = await importLogLines([...lines, "{oops"]);
    const it = imported.records[Symbol.asyncIterator]();
    expect((await it.next()).value).toMatchObject({ kind: "entry" });
    expect((await it.next()).value).toMatchObject({ kind: "entry" });
    await expect(it.next()).rejects.toBeInstanceOf(ImportError);
  });
});
