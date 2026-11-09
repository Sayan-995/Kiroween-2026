import { canonicalizeToString, createSha256 } from "@syncengine/canonical";
import type { CanonicalValue } from "@syncengine/canonical";
import type { Checkpoint, LogEntry, LogStore, Receipt, RoomId, SignedAction } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { LogReader, LogWriter, createHeader, exportLog, exportLogLines } from "./index.js";

const sha = createSha256();
const header = createHeader({ appId: "app", appVersion: 1, hashAlgorithm: sha });
const act = (n: number): SignedAction => ({
  action: { type: "t", payload: { n }, actionId: `a${n}`, baseSeq: n - 1, actor: "u" },
});

function memoryStore(): LogStore {
  const rooms = new Map<RoomId, LogEntry[]>();
  return {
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
}

async function setup(count: number) {
  const store = memoryStore();
  const writer = new LogWriter({ store, room: "r", header, hashAlgorithm: sha });
  for (let i = 1; i <= count; i++) await writer.append(i * 10, act(i));
  return new LogReader({ store, room: "r" });
}

const checkpoint: Checkpoint = { seq: 2, stateHash: "aa", entryHash: "bb", time: 20 };
const receipt: Receipt = { seq: 2, digest: "cc", anchor: "test", proof: { ok: true } };

async function collect<T>(it: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const v of it) out.push(v);
  return out;
}

describe("exportLog", () => {
  it("produces the defined file shape", async () => {
    const reader = await setup(3);
    const file = await exportLog({ reader, header, checkpoints: [checkpoint], receipts: [receipt] });
    expect(Object.keys(file).sort()).toEqual(["checkpoints", "entries", "formatVersion", "header", "receipts"]);
    expect(file.formatVersion).toBe(header.formatVersion);
    expect(file.header).toEqual(header);
    expect(file.entries.map((e) => e.seq)).toEqual([1, 2, 3]);
    expect(file.checkpoints).toEqual([checkpoint]);
    expect(file.receipts).toEqual([receipt]);
  });

  it("exports an empty log with empty arrays", async () => {
    const file = await exportLog({ reader: await setup(0), header });
    expect(file.entries).toEqual([]);
    expect(file.checkpoints).toEqual([]);
    expect(file.receipts).toEqual([]);
  });

  it("refuses a header with an unsupported format version", async () => {
    const reader = await setup(1);
    await expect(exportLog({ reader, header: { ...header, formatVersion: "999" } })).rejects.toMatchObject({
      code: "UNSUPPORTED_FORMAT_VERSION",
    });
  });
});

describe("exportLogLines", () => {
  it("streams the header first, then entries, checkpoints and receipts as canonical lines", async () => {
    const reader = await setup(2);
    async function* receipts() {
      yield receipt;
    }
    const lines = await collect(exportLogLines({ reader, header, checkpoints: [checkpoint], receipts: receipts() }));
    const parsed = lines.map((l) => JSON.parse(l) as { kind: string });
    expect(parsed.map((r) => r.kind)).toEqual(["header", "entry", "entry", "checkpoint", "receipt"]);
    expect(lines.every((l) => !l.includes("\n"))).toBe(true);
    expect(lines[3]).toBe(canonicalizeToString({ kind: "checkpoint", checkpoint } as unknown as CanonicalValue));
  });

  it("carries the same content as the in-memory file", async () => {
    const reader = await setup(3);
    const opts = { reader, header, checkpoints: [checkpoint], receipts: [receipt] };
    const file = await exportLog(opts);
    const recs = (await collect(exportLogLines(opts))).map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(recs.filter((r) => r.kind === "entry").map((r) => r.entry)).toEqual(JSON.parse(JSON.stringify(file.entries)));
  });

  it("emits the header before reading any entry", async () => {
    let touched = false;
    const store = memoryStore();
    const reader = new LogReader({
      room: "r",
      store: {
        ...store,
        async head(room) {
          touched = true;
          return store.head(room);
        },
      },
    });
    const it = exportLogLines({ reader, header })[Symbol.asyncIterator]();
    const first = await it.next();
    expect(JSON.parse(first.value as string).kind).toBe("header");
    expect(touched).toBe(false);
    await it.return?.(undefined);
  });
});
