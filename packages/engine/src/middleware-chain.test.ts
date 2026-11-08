import { ErrorCodes } from "@syncengine/contracts";
import type { Middleware, MiddlewareContext, Outcome, SignedAction } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { MiddlewareChain, NextCalledTwiceError } from "./middleware-chain.js";

const env = {
  action: { type: "t", payload: null, actionId: "a1", baseSeq: 0, actor: "u1" },
} as unknown as SignedAction;
const ctx: MiddlewareContext = { room: "r", actor: "u1", role: "member", time: 1 };
const accepted = { ok: true, entry: { seq: 1 } } as unknown as Outcome;

describe("MiddlewareChain", () => {
  it("calls the terminal directly when empty", async () => {
    const out = await new MiddlewareChain().run(env, ctx, async () => accepted);
    expect(out).toBe(accepted);
  });

  it("runs stages in order, outermost first, and unwinds in reverse", async () => {
    const trace: string[] = [];
    const tag = (name: string): Middleware => ({
      async handle(_e, _c, next) {
        trace.push(`in:${name}`);
        const out = await next();
        trace.push(`out:${name}`);
        return out;
      },
    });
    const chain = new MiddlewareChain([tag("a"), tag("b")]).use(tag("c"));
    await chain.run(env, ctx, async () => {
      trace.push("terminal");
      return accepted;
    });
    expect(trace).toEqual(["in:a", "in:b", "in:c", "terminal", "out:c", "out:b", "out:a"]);
  });

  it("short-circuits when a stage rejects without calling next", async () => {
    const rejection: Outcome = { ok: false, code: ErrorCodes.RATE_LIMITED, message: "slow" };
    let reached = false;
    const chain = new MiddlewareChain([
      { handle: async () => rejection },
      {
        handle: async (_e, _c, next) => {
          reached = true;
          return next();
        },
      },
    ]);
    const out = await chain.run(env, ctx, async () => {
      reached = true;
      return accepted;
    });
    expect(out).toBe(rejection);
    expect(reached).toBe(false);
  });

  it("lets a stage adapt the downstream outcome", async () => {
    const rejection: Outcome = { ok: false, code: ErrorCodes.RATE_LIMITED, message: "x" };
    const chain = new MiddlewareChain([{ handle: async (_e, _c, next) => (await next(), rejection) }]);
    expect(await chain.run(env, ctx, async () => accepted)).toBe(rejection);
  });

  it("rejects when next is called twice", async () => {
    const chain = new MiddlewareChain([
      {
        handle: async (_e, _c, next) => {
          await next();
          return next();
        },
      },
    ]);
    await expect(chain.run(env, ctx, async () => accepted)).rejects.toBeInstanceOf(
      NextCalledTwiceError,
    );
  });

  it("surfaces synchronous throws as rejected promises", async () => {
    const chain = new MiddlewareChain([
      {
        handle: () => {
          throw new Error("boom");
        },
      },
    ]);
    await expect(chain.run(env, ctx, async () => accepted)).rejects.toThrow("boom");
  });

  it("use() does not mutate the original chain", () => {
    const base = new MiddlewareChain();
    const extended = base.use({ handle: (_e, _c, next) => next() });
    expect(base.length).toBe(0);
    expect(extended.length).toBe(1);
  });
});
