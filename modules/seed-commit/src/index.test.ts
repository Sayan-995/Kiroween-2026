import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { createSha256 } from "@syncengine/canonical";
import type { AppDefinition, LogHeader, RoomId, Schema, VerifyContext } from "@syncengine/contracts";
import { createServer } from "@syncengine/rooms";
import { createMemoryLogStore } from "@syncengine/store";
import { FakeClock } from "@syncengine/test-kit";
import {
  PACKAGE_NAME,
  checkReveal,
  commitSeed,
  createSeedCommitModule,
  createSeedVerifyStep,
  verifyReveal,
} from "./index.js";

const alg = createSha256();

function ctxWith(seedCommitment?: string): VerifyContext {
  const header: LogHeader = {
    appId: "app",
    appVersion: 1,
    formatVersion: "1",
    hashAlgorithm: alg.name,
    ...(seedCommitment !== undefined && { seedCommitment }),
  } as LogHeader;
  return {
    header,
    hashAlgorithm: alg,
    entries: async function* () {
      /* no entries needed */
    },
  };
}

describe("commit and reveal", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/seed-commit");
  });

  it("commits to the known SHA-256 of the seed", () => {
    expect(commitSeed(alg, "abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("is deterministic and rejects an empty seed", () => {
    expect(commitSeed(alg, "s1")).toBe(commitSeed(alg, "s1"));
    expect(() => commitSeed(alg, "")).toThrow(RangeError);
  });

  it("accepts the committed seed and rejects any other", () => {
    const c = commitSeed(alg, "secret");
    expect(verifyReveal(alg, c, "secret")).toBe(true);
    expect(verifyReveal(alg, c.toUpperCase(), "secret")).toBe(true);
    expect(verifyReveal(alg, c, "other")).toBe(false);
    expect(verifyReveal(alg, c, "")).toBe(false);
  });

  it("property: a reveal verifies only for the seed that was committed", () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1 }), fc.string({ minLength: 1 }), (a, b) => {
        const c = commitSeed(alg, a);
        expect(verifyReveal(alg, c, a)).toBe(true);
        expect(verifyReveal(alg, c, b)).toBe(a === b);
      }),
    );
  });

  it("reports a missing commitment", () => {
    expect(checkReveal(alg, undefined, "x")).toBe("no-commitment");
    expect(checkReveal(alg, commitSeed(alg, "y"), "x")).toBe("mismatch");
  });
});

describe("verify step", () => {
  it("passes while the seed is unrevealed, even without a commitment", async () => {
    const step = createSeedVerifyStep({ reveal: () => undefined });
    expect(await step.run(ctxWith())).toBeUndefined();
  });

  it("passes when the reveal matches the header commitment", async () => {
    const step = createSeedVerifyStep({ reveal: async () => "secret" });
    expect(await step.run(ctxWith(commitSeed(alg, "secret")))).toBeUndefined();
  });

  it("fails on a mismatched reveal and on a reveal with no commitment", async () => {
    const step = createSeedVerifyStep({ reveal: () => "forged" });
    expect(await step.run(ctxWith(commitSeed(alg, "secret")))).toMatchObject({
      failedAtSeq: 0,
      reason: expect.stringContaining("mismatch"),
    });
    expect(await step.run(ctxWith())).toMatchObject({ reason: expect.stringContaining("no-commitment") });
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
  id: "seed",
  version: 1,
  actions: { add: { schema, policy: "strict", paths: () => ["/total"] } },
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};
const ROOM = "r" as RoomId;

describe("seed-commit module", () => {
  it("registers its verify step through the builder host and keeps a running room verifiable", async () => {
    const server = createServer(app)
      .clock(new FakeClock(1_000))
      .store(createMemoryLogStore())
      .hashAlgorithm(alg)
      .module(createSeedCommitModule({ reveal: () => undefined }))
      .build();
    await server.join(ROOM, "alice");
    expect(server.verifySteps.map((s) => s.name)).toEqual(["seed-commit"]);
    expect(await server.verifyRoom(ROOM)).toMatchObject({ ok: true });
    await server.close();
  });

  it("fails room verification when a revealed seed does not match the header", async () => {
    const server = createServer(app)
      .clock(new FakeClock(1_000))
      .store(createMemoryLogStore())
      .hashAlgorithm(alg)
      .module(createSeedCommitModule({ reveal: () => "forged" }))
      .build();
    await server.join(ROOM, "alice");
    expect(await server.verifyRoom(ROOM)).toMatchObject({ ok: false });
    await server.close();
  });
});
