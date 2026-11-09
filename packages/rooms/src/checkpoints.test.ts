import { createSha256, rngForEntry } from "@syncengine/canonical";
import type { AppDefinition, RoomId, Schema, SignedAction } from "@syncengine/contracts";
import { createHeader } from "@syncengine/log";
import { checkpointEveryNEntries, checkpointOnClose, neverCheckpoint } from "@syncengine/replay";
import { createMemoryCheckpointStore, createMemoryLogStore } from "@syncengine/store";
import { verifyLog } from "@syncengine/verify";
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
  id: "checkpoints",
  version: 1,
  actions: { add: { schema } },
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};

const room = "r" as RoomId;
const add = (n: number): SignedAction => ({
  action: { type: "add", payload: n, actionId: `a${n}`, baseSeq: 0, actor: "u" },
});
const alg = createSha256();

async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const item of items) out.push(item);
  return out;
}

describe("rooms and checkpoints", () => {
  it("writes checkpoints by policy that verification accepts", async () => {
    const log = createMemoryLogStore();
    const checkpoints = createMemoryCheckpointStore();
    const server = createServer(app)
      .clock({ now: () => 5 })
      .store(log)
      .checkpointStore(checkpoints)
      .checkpointPolicy(checkpointEveryNEntries(2))
      .build();
    await server.join(room, "u");
    for (let i = 1; i <= 5; i++) await server.submit(room, add(i));
    await server.close();

    const written = await collect(checkpoints.list(room));
    expect(written.map((c) => c.seq)).toEqual([2, 4]);

    const header = createHeader({ appId: app.id, appVersion: app.version, hashAlgorithm: alg });
    const options = { app, hashAlgorithm: alg, rngFor: (seq: number) => rngForEntry(alg, room, seq) };
    const result = await verifyLog(
      {
        header,
        entries: () => log.read(room, 1, 5),
        checkpoints: () => checkpoints.list(room),
      },
      options,
    );
    expect(result).toMatchObject({ ok: true });

    // A tampered checkpoint is caught.
    const bad = written.map((c) => ({ ...c, stateHash: "00" }));
    const rejected = await verifyLog(
      { header, entries: () => log.read(room, 1, 5), checkpoints: () => bad },
      options,
    );
    expect(rejected).toMatchObject({ ok: false });
  });

  it("checkpoints on close when asked and never otherwise", async () => {
    const checkpoints = createMemoryCheckpointStore();
    const server = createServer(app)
      .clock({ now: () => 7 })
      .checkpointStore(checkpoints)
      .checkpointPolicy(checkpointOnClose())
      .build();
    await server.join(room, "u");
    await server.submit(room, add(1));
    expect(await checkpoints.latest(room)).toBeUndefined();
    await server.close();
    expect(await checkpoints.latest(room)).toMatchObject({ seq: 1, time: 7 });

    const quiet = createMemoryCheckpointStore();
    const none = createServer(app).clock({ now: () => 1 }).checkpointStore(quiet).checkpointPolicy(neverCheckpoint()).build();
    await none.join(room, "u");
    await none.submit(room, add(1));
    await none.close();
    expect(await quiet.latest(room)).toBeUndefined();
  });
});
