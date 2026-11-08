import { ErrorCodes } from "@syncengine/contracts";
import type { MiddlewareContext, Outcome, Schema, SignedAction } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { MiddlewareChain } from "./middleware-chain.js";
import { ShapeValidation } from "./shape-middleware.js";

const ctx: MiddlewareContext = { room: "r", actor: "u1", role: "member", time: 1 };
const accepted = { ok: true, entry: { seq: 1 } } as unknown as Outcome;

const numberSchema: Schema = {
  safeParse: (v) =>
    typeof v === "number" ? { success: true } : { success: false, message: "expected number" },
};

function make(overrides: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  return {
    action: { type: "add", payload: 1, actionId: "a1", baseSeq: 0, actor: "u1", ...overrides },
    ...extra,
  } as unknown as SignedAction;
}

async function run(env: unknown, schema: Schema = numberSchema) {
  let reached = false;
  const chain = new MiddlewareChain([new ShapeValidation({ add: { schema } })]);
  const out = await chain.run(env as SignedAction, ctx, async () => {
    reached = true;
    return accepted;
  });
  return { out, reached };
}

describe("ShapeValidation", () => {
  it("passes a well-formed action to the next stage", async () => {
    const { out, reached } = await run(make());
    expect(out).toBe(accepted);
    expect(reached).toBe(true);
  });

  it("rejects a payload that fails the schema", async () => {
    const { out, reached } = await run(make({ payload: "x" }));
    expect(out).toMatchObject({ ok: false, code: ErrorCodes.INVALID_SHAPE, message: "expected number" });
    expect(reached).toBe(false);
  });

  it("rejects an unknown action type, including inherited names", async () => {
    for (const type of ["nope", "toString"]) {
      const { out } = await run(make({ type }));
      expect(out).toMatchObject({ ok: false, code: ErrorCodes.INVALID_SHAPE });
    }
  });

  it.each([
    ["non-object envelope", null, "envelope"],
    ["missing action", {}, "action"],
    ["empty type", make({ type: "" }), "type"],
    ["missing actionId", make({ actionId: undefined }), "actionId"],
    ["numeric actor", make({ actor: 5 }), "actor"],
    ["negative baseSeq", make({ baseSeq: -1 }), "baseSeq"],
    ["fractional baseSeq", make({ baseSeq: 1.5 }), "baseSeq"],
    ["string baseSeq", make({ baseSeq: "1" }), "baseSeq"],
    ["bad signature", make({}, { signature: 1 }), "signature"],
    ["bad publicKey", make({}, { publicKey: {} }), "publicKey"],
  ])("rejects %s", async (_name, env, field) => {
    const { out, reached } = await run(env);
    expect(out).toMatchObject({
      ok: false,
      code: ErrorCodes.INVALID_SHAPE,
      details: { field },
    });
    expect(reached).toBe(false);
  });

  it("rejects when the schema throws", async () => {
    const throwing: Schema = {
      safeParse() {
        throw new Error("boom");
      },
    };
    const { out } = await run(make(), throwing);
    expect(out).toMatchObject({ ok: false, code: ErrorCodes.INVALID_SHAPE });
  });
});
