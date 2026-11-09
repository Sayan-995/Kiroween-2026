import { ErrorCodes } from "@syncengine/contracts";
import type { Outcome, SignedAction } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { MiddlewareChain } from "./middleware-chain.js";
import { RateLimit, type RateLimitOptions } from "./rate-limit-middleware.js";

const accepted = { ok: true, entry: { seq: 1 } } as unknown as Outcome;
const env = {} as SignedAction;

function setup(options: Partial<RateLimitOptions> = {}) {
  const limiter = new RateLimit({ capacity: 2, refillTokens: 1, refillInterval: 10, ...options });
  const chain = new MiddlewareChain([limiter]);
  const send = (room: string, actor: string, time: number) =>
    chain.run(env, { room, actor, role: "member", time }, async () => accepted);
  return { limiter, send };
}

describe("RateLimit", () => {
  it("allows a burst up to capacity then rejects with RATE_LIMITED", async () => {
    const { send } = setup();
    expect(await send("r", "a", 0)).toBe(accepted);
    expect(await send("r", "a", 0)).toBe(accepted);
    expect(await send("r", "a", 0)).toMatchObject({
      ok: false,
      code: ErrorCodes.RATE_LIMITED,
      details: { retryAfter: 10 },
    });
  });

  it("refills with logical time and caps at capacity", async () => {
    const { send } = setup();
    await send("r", "a", 0);
    await send("r", "a", 0);
    expect(await send("r", "a", 9)).toMatchObject({ ok: false });
    expect(await send("r", "a", 10)).toBe(accepted);
    expect(await send("r", "a", 10)).toMatchObject({ ok: false });
    // a long idle period never yields more than capacity
    expect(await send("r", "a", 1000)).toBe(accepted);
    expect(await send("r", "a", 1000)).toBe(accepted);
    expect(await send("r", "a", 1000)).toMatchObject({ ok: false });
  });

  it("isolates actors and rooms", async () => {
    const { send } = setup({ capacity: 1 });
    expect(await send("r1", "a", 0)).toBe(accepted);
    expect(await send("r1", "a", 0)).toMatchObject({ ok: false });
    expect(await send("r1", "b", 0)).toBe(accepted);
    expect(await send("r2", "a", 0)).toBe(accepted);
  });

  it("tolerates time moving backwards without minting tokens", async () => {
    const { send } = setup({ capacity: 1 });
    await send("r", "a", 100);
    expect(await send("r", "a", 50)).toMatchObject({ ok: false });
  });

  it("bounds tracked actors and rooms", async () => {
    const { limiter, send } = setup({ maxActorsPerRoom: 3, maxRooms: 2 });
    for (let i = 0; i < 20; i++) await send("r1", `a${i}`, 0);
    expect(limiter.size).toBeLessThanOrEqual(3);
    for (let i = 0; i < 10; i++) await send(`room${i}`, "a", 0);
    expect(limiter.size).toBeLessThanOrEqual(6);
  });

  it("drops fully refilled buckets when the cap is reached", async () => {
    const { limiter, send } = setup({ maxActorsPerRoom: 2 });
    await send("r", "a", 0);
    await send("r", "b", 0);
    await send("r", "c", 1000);
    expect(limiter.size).toBe(1);
  });

  it("rejects invalid options", () => {
    expect(() => new RateLimit({ capacity: 0, refillTokens: 1, refillInterval: 1 })).toThrow(RangeError);
  });
});
