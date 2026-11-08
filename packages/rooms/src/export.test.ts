import { createSha256, rngForEntry } from "@syncengine/canonical";
import type { AppDefinition, RoomId, Schema, SignedAction, VerifyStep } from "@syncengine/contracts";
import { checkpointEveryNEntries } from "@syncengine/replay";
import { createMemoryCheckpointStore, createMemoryReceiptStore } from "@syncengine/store";
import { verifyExportLines } from "@syncengine/verify";
import { describe, expect, it } from "vitest";
import { createServer } from "./server.js";

interface State {
  total: number;
}
interface Act {
  type: "add";
  payload: number;
}

const schema: Schema = { safeParse: () => ({ success: true }) };
const app: AppDefinition<State, Act> = {
  id: "export",
  version: 1,
  actions: { add: { schema } },
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};

const room = "r" as RoomId;
const alg = createSha256();
const add = (n: number): SignedAction => ({
  action: { type: "add", payload: n, actionId: `a${n}`, baseSeq: 0, actor: "u" },
});
const offline = {
  app,
  hashAlgorithm: alg,
  rngFor: (seq: number) => rngForEntry(alg, room, seq),
  roleOf: () => "replay",
};

async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of items) out.push(item);
  return out;
}

async function liveServer(steps: VerifyStep[] = []) {
  const receipts = createMemoryReceiptStore();
  const builder = createServer(app)
    .clock({ now: () => 5 })
    .checkpointStore(createMemoryCheckpointStore())
    .checkpointPolicy(checkpointEveryNEntries(2))
    .receiptStore(receipts);
  for (const step of steps) builder.verifyStep(step);
  const server = builder.build();
  await server.join(room, "u");
  for (let i = 1; i <= 4; i++) await server.submit(room, add(i));
  await receipts.put(room, { seq: 4, digest: "d", anchor: "test", proof: null });
  return server;
}

describe("exporting and verifying a running room", () => {
  it("exports header, entries, checkpoints and receipts that verify offline", async () => {
    const server = await liveServer();
    const lines = await collect(server.exportRoom(room));
    const kinds = lines.map((l) => (JSON.parse(l) as { kind: string }).kind);
    expect(kinds).toEqual(["header", "entry", "entry", "entry", "entry", "checkpoint", "checkpoint", "receipt"]);
    expect(await verifyExportLines(() => lines, offline)).toMatchObject({ ok: true });
    expect(await server.verifyRoom(room)).toMatchObject({ ok: true });
  });

  it("fails a tampered export at the tampered entry", async () => {
    const server = await liveServer();
    const lines = await collect(server.exportRoom(room));
    const tampered = lines.map((l) => (l.includes('"kind":"entry"') && l.includes('"seq":3') ? l.replace('"payload":3', '"payload":9') : l));
    expect(tampered).not.toEqual(lines);
    expect(await verifyExportLines(() => tampered, offline)).toMatchObject({ ok: false, failedAtSeq: 3 });
  });

  it("runs registered module steps in verifyRoom", async () => {
    const seen: string[] = [];
    const step: VerifyStep = {
      name: "module-check",
      run: async (ctx) => {
        for await (const entry of ctx.entries()) seen.push(entry.signedAction.action.actionId);
        return { failedAtSeq: 2, reason: "module says no" };
      },
    };
    const server = await liveServer([step]);
    expect(await server.verifyRoom(room)).toMatchObject({ ok: false, step: "module-check", failedAtSeq: 2 });
    expect(seen).toEqual(["a1", "a2", "a3", "a4"]);
  });
});
