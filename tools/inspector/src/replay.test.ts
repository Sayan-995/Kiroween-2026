import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSha256 } from "@syncengine/canonical";
import type { AppDefinition, LogEntry, LogStore, RoomId, SeededRng, SignedAction } from "@syncengine/contracts";
import { LogReader, LogWriter, createHeader, exportLogLines } from "@syncengine/log";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openLog } from "./index.js";

interface State {
  x: number;
  y: number;
}
type Action = { type: "inc" | "dec"; payload: { n: number } };

const app: AppDefinition<State, Action> = {
  id: "app",
  version: 1,
  actions: {},
  initialState: () => ({ x: 0, y: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => (a.type === "inc" ? { ...s, x: s.x + 1 } : { ...s, y: s.y + a.payload.n }),
};
const rngFor = (): SeededRng => ({ nextInt: () => 0 });

const sha = createSha256();
const header = createHeader({ appId: "app", appVersion: 1, hashAlgorithm: sha });
// Actions 1..6: odd -> inc (changes /x), even -> dec (changes /y), except n=4 adds 0 (no change).
const act = (n: number): SignedAction => ({
  action: {
    type: n % 2 ? "inc" : "dec",
    payload: { n: n === 4 ? 0 : n },
    actionId: `a${n}`,
    baseSeq: n - 1,
    actor: `u${n}`,
  },
});
const COUNT = 6;

let dir = "";
let path = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "inspector-replay-"));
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
  for (let i = 1; i <= COUNT; i++) await writer.append(i * 10, act(i));
  const lines: string[] = [];
  for await (const line of exportLogLines({ reader: new LogReader({ store, room: "r" }), header })) lines.push(line);
  path = join(dir, "log.ndjson");
  await writeFile(path, lines.join("\n"));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

/** Brute force: fold every prefix directly and record which seqs touched each path. */
function bruteForce(): { states: State[]; changes: Map<string, number[]> } {
  const states: State[] = [app.initialState({ rng: rngFor(), time: 0 })];
  const changes = new Map<string, number[]>();
  for (let seq = 1; seq <= COUNT; seq++) {
    const before = states[seq - 1] as State;
    const after = app.apply(before, act(seq).action as unknown as Action, {} as never);
    states.push(after);
    for (const key of ["x", "y"] as const) {
      if (before[key] !== after[key]) changes.set(`/${key}`, [...(changes.get(`/${key}`) ?? []), seq]);
    }
  }
  return { states, changes };
}

describe("inspector replay views", () => {
  it("stateAt equals a brute-force fold at every sequence", async () => {
    const log = await openLog<State, Action>(path, { replay: { app, rngFor } });
    const { states } = bruteForce();
    for (let seq = 0; seq <= COUNT; seq++) {
      expect(await log.stateAt(seq)).toEqual({ seq, state: states[seq] });
    }
    await expect(log.stateAt(COUNT + 1)).rejects.toMatchObject({ name: "ReplayError" });
  });

  it("blame lastChange, history and changedSince equal a brute-force scan, now and in the past", async () => {
    const log = await openLog<State, Action>(path, { replay: { app, rngFor } });
    const blame = await log.blame();
    const { changes } = bruteForce();
    for (const path of ["/x", "/y", "/z"]) {
      const seqs = changes.get(path) ?? [];
      for (let at = 0; at <= COUNT; at++) {
        const upTo = seqs.filter((s) => s <= at);
        expect(blame.history(path, at).map((c) => c.seq)).toEqual(upTo);
        expect(blame.lastChange(path, at)?.seq).toBe(upTo.at(-1));
        for (let since = 0; since <= at; since++) {
          const expected = upTo.at(-1) !== undefined && (upTo.at(-1) as number) > since ? [upTo.at(-1)] : [];
          expect(blame.changedSince([path], since, at).map((c) => c.change.seq)).toEqual(expected);
        }
      }
    }
    expect(blame.lastChange("/x")).toMatchObject({ seq: 5, actionId: "a5", actor: "u5" });
    expect(await log.blame()).toBe(blame);
  });

  it("rejects state and blame views when no replay options were given", async () => {
    const log = await openLog(path);
    await expect(log.stateAt(1)).rejects.toMatchObject({ code: "NO_APP" });
    await expect(log.blame()).rejects.toMatchObject({ code: "NO_APP" });
  });
});
