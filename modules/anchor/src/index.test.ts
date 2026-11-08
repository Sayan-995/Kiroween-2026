import { describe, expect, it } from "vitest";
import { createSha256 } from "@syncengine/canonical";
import { checkpointEveryNEntries } from "@syncengine/replay";
import { createServer } from "@syncengine/rooms";
import { createMemoryCheckpointStore, createMemoryLogStore, createMemoryReceiptStore } from "@syncengine/store";
import { FakeClock } from "@syncengine/test-kit";
import type {
  Action,
  AnchorAdapter,
  AppDefinition,
  LogEntry,
  Schema,
  Checkpoint,
  LifecycleHook,
  Receipt,
  ReceiptStore,
  ServerBuilderHost,
  VerifyContext,
  VerifyStep,
} from "@syncengine/contracts";
import {
  PACKAGE_NAME,
  createAnchorHook,
  createAnchorModule,
  createAnchorVerifyStep,
  createUnanchoredAdapter,
  getAnchorStatus,
  UNANCHORED,
} from "./index.js";

const room = "room-1";

function checkpoint(seq: number): Checkpoint {
  return { seq, stateHash: `state-${seq}`, entryHash: `head-${seq}`, time: seq };
}

function fakeAdapter(opts: { failPublish?: boolean; rejected?: Set<string> } = {}): AnchorAdapter & { published: string[] } {
  const published: string[] = [];
  return {
    name: "fake",
    published,
    async publish(digest) {
      if (opts.failPublish) throw new Error("offline");
      published.push(digest);
      return { seq: 0, digest, anchor: "fake", proof: { n: published.length } };
    },
    async verify(receipt) {
      return !opts.rejected?.has(receipt.digest);
    },
  };
}

function memoryReceipts(): ReceiptStore {
  const byRoom = new Map<string, Receipt[]>();
  return {
    async put(r, receipt) {
      byRoom.set(r, [...(byRoom.get(r) ?? []), receipt]);
    },
    async list(r) {
      return [...(byRoom.get(r) ?? [])].sort((a, b) => a.seq - b.seq);
    },
  };
}

function ctxWith(checkpoints: Checkpoint[] | undefined): VerifyContext {
  return {
    header: {} as VerifyContext["header"],
    hashAlgorithm: {} as VerifyContext["hashAlgorithm"],
    entries: async function* () {},
    ...(checkpoints ? { checkpoints: () => checkpoints } : {}),
  };
}

describe("anchor", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/anchor");
  });

  it("publishes the checkpoint digest and stores the receipt without blocking", async () => {
    const adapter = fakeAdapter();
    const receipts = memoryReceipts();
    const hook = createAnchorHook(adapter, receipts);
    const result = hook.onCheckpoint?.(room, checkpoint(5));
    expect(result).toBeUndefined();
    expect(await receipts.list(room)).toEqual([]);
    await hook.flush();
    expect(adapter.published).toEqual(["head-5"]);
    expect((await receipts.list(room)).map((r) => [r.seq, r.digest])).toEqual([[5, "head-5"]]);
  });

  it("reports publish failures to onError and does not throw", async () => {
    const errors: unknown[] = [];
    const receipts = memoryReceipts();
    const hook = createAnchorHook(fakeAdapter({ failPublish: true }), receipts, {
      onError: (_r, cp, e) => errors.push([cp.seq, (e as Error).message]),
    });
    hook.onCheckpoint?.(room, checkpoint(1));
    await hook.flush();
    expect(errors).toEqual([[1, "offline"]]);
    expect(await receipts.list(room)).toEqual([]);
  });

  it("verify step passes for valid receipts and flags rejected ones", async () => {
    const receipts = memoryReceipts();
    const hook = createAnchorHook(fakeAdapter(), receipts);
    hook.onCheckpoint?.(room, checkpoint(1));
    hook.onCheckpoint?.(room, checkpoint(2));
    await hook.flush();
    const cps = [checkpoint(1), checkpoint(2)];
    expect(await createAnchorVerifyStep(fakeAdapter(), receipts, room).run(ctxWith(cps))).toBeUndefined();
    const failure = await createAnchorVerifyStep(fakeAdapter({ rejected: new Set(["head-2"]) }), receipts, room).run(ctxWith(cps));
    expect(failure?.failedAtSeq).toBe(2);
  });

  it("verify step flags a receipt that does not match the checkpoint", async () => {
    const receipts = memoryReceipts();
    await receipts.put(room, { seq: 3, digest: "forged", anchor: "fake", proof: null });
    const failure = await createAnchorVerifyStep(fakeAdapter(), receipts, room).run(ctxWith([checkpoint(3)]));
    expect(failure?.failedAtSeq).toBe(3);
  });

  it("module registers the receipt store, hook and verify step on the host", () => {
    const calls: string[] = [];
    const host = {
      receiptStore: () => calls.push("receiptStore"),
      hook: (h: LifecycleHook) => calls.push(`hook:${typeof h.onCheckpoint}`),
      verifyStep: (s: VerifyStep) => calls.push(`step:${s.name}`),
    } as unknown as ServerBuilderHost;
    createAnchorModule(fakeAdapter(), memoryReceipts(), { verifyRoom: room }).install(host);
    expect(calls).toEqual(["receiptStore", "hook:function", "step:anchors"]);
  });
});

describe("unanchored fallback", () => {
  it("records an unanchored receipt with no proof and verifies only that shape", async () => {
    const adapter = createUnanchoredAdapter();
    const receipts = memoryReceipts();
    const hook = createAnchorHook(adapter, receipts);
    hook.onCheckpoint?.(room, checkpoint(4));
    await hook.flush();
    const [receipt] = await receipts.list(room);
    expect(receipt).toEqual({ seq: 4, digest: "head-4", anchor: UNANCHORED, proof: null });
    expect(await adapter.verify(receipt!)).toBe(true);
    expect(await adapter.verify({ ...receipt!, anchor: "other" })).toBe(false);
    expect(await adapter.verify({ ...receipt!, proof: { n: 1 } })).toBe(false);
    expect(await createAnchorVerifyStep(adapter, receipts, room).run(ctxWith([checkpoint(4)]))).toBeUndefined();
  });

  it("reports anchored, partial and unanchored status", async () => {
    const receipts = memoryReceipts();
    expect(await getAnchorStatus(receipts, room)).toMatchObject({ status: "unanchored", unanchoredSeqs: [] });
    await receipts.put(room, { seq: 1, digest: "a", anchor: UNANCHORED, proof: null });
    expect(await getAnchorStatus(receipts, room)).toEqual({ status: "unanchored", anchoredSeqs: [], unanchoredSeqs: [1] });
    await receipts.put(room, { seq: 2, digest: "b", anchor: "fake", proof: {} });
    expect(await getAnchorStatus(receipts, room)).toEqual({ status: "partial", anchoredSeqs: [2], unanchoredSeqs: [1] });
    expect((await getAnchorStatus(memoryReceipts(), room)).status).toBe("unanchored");
  });

  it("a real adapter rejects an unanchored receipt in the verify step", async () => {
    const receipts = memoryReceipts();
    await receipts.put(room, { seq: 1, digest: "head-1", anchor: UNANCHORED, proof: null });
    const adapter: AnchorAdapter = { ...fakeAdapter(), verify: async (r) => r.anchor === "fake" };
    const failure = await createAnchorVerifyStep(adapter, receipts, room).run(ctxWith([checkpoint(1)]));
    expect(failure).toEqual({ failedAtSeq: 1, reason: "anchor receipt rejected by fake" });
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
  id: "anchor-e2e",
  version: 1,
  actions: { add: { schema, policy: "strict", paths: () => ["/total"] } },
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};
const inc = (id: string, baseSeq: number): Action => ({ type: "add", payload: 1, actionId: id, baseSeq, actor: "alice" });

async function until(check: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 100 && !(await check()); i++) await new Promise<void>((resolve) => setImmediate(resolve));
}

describe("anchoring through a real server", () => {
  const build = (store = createMemoryLogStore(), module?: ReturnType<typeof createAnchorModule>) => {
    const builder = createServer(app)
      .clock(new FakeClock(1_000))
      .store(store)
      .hashAlgorithm(createSha256())
      .checkpointStore(createMemoryCheckpointStore())
      .checkpointPolicy(checkpointEveryNEntries(2));
    return (module ? builder.module(module) : builder).build();
  };

  it("anchors checkpoints and verifyRoom checks the receipts", async () => {
    const receipts = createMemoryReceiptStore();
    const server = build(undefined, createAnchorModule(createUnanchoredAdapter(), receipts, { verifyRoom: room }));
    await server.join(room, "alice");
    for (let i = 0; i < 4; i++) await server.submit(room, { action: inc(`a${i}`, i) });
    await until(async () => (await receipts.list(room)).length >= 2);

    expect((await receipts.list(room)).map((r) => [r.seq, r.anchor])).toEqual([[2, UNANCHORED], [4, UNANCHORED]]);
    expect(server.verifySteps.map((s) => s.name)).toContain("anchors");
    expect(await server.verifyRoom(room)).toMatchObject({ ok: true });
    expect((await getAnchorStatus(receipts, room)).status).toBe("unanchored");

    await receipts.put(room, { seq: 4, digest: "forged", anchor: UNANCHORED, proof: null });
    expect(await server.verifyRoom(room)).toMatchObject({ ok: false });
    await server.close();
  });

  it("does not change existing logs", async () => {
    const store = createMemoryLogStore();
    const plain = build(store);
    await plain.join(room, "alice");
    await plain.submit(room, { action: inc("old", 0) });
    await plain.close();
    const read = async (): Promise<LogEntry[]> => {
      const out: LogEntry[] = [];
      for await (const e of store.read(room, 1, 1000)) out.push(e);
      return out;
    };
    const before = await read();

    const receipts = createMemoryReceiptStore();
    const server = build(store, createAnchorModule(createUnanchoredAdapter(), receipts, { verifyRoom: room }));
    await server.join(room, "alice");
    await server.submit(room, { action: inc("new", 1) });
    await until(async () => (await receipts.list(room)).length >= 1);

    const after = await read();
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after).toHaveLength(2);
    expect(await server.verifyRoom(room)).toMatchObject({ ok: true });
    await server.close();
  });
});