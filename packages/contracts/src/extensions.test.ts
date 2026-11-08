import { describe, expect, it } from "vitest";
import { ErrorCodes } from "./index.js";
import type {
  AnchorAdapter,
  LifecycleHook,
  LogEntry,
  Middleware,
  MiddlewareContext,
  Outcome,
  Receipt,
  SignedAction,
} from "./index.js";

const signed: SignedAction = {
  action: { type: "t", payload: null, actionId: "a1", baseSeq: 0, actor: "u1" },
};
const ctx: MiddlewareContext = { room: "r", actor: "u1", role: "member", time: 1 };
const entry: LogEntry = { seq: 1, signedAction: signed, prevHash: "p", hash: "h", time: 1 };

describe("extension ports", () => {
  it("Middleware chain can reject or pass through", async () => {
    const guard: Middleware = {
      async handle(env, _c, next) {
        if (env.action.type === "blocked") {
          return { ok: false, code: ErrorCodes.FORBIDDEN, message: "no" };
        }
        return next();
      },
    };
    const accepted: Outcome = { ok: true, entry };
    expect(await guard.handle(signed, ctx, async () => accepted)).toBe(accepted);
    const blocked = { action: { ...signed.action, type: "blocked" } };
    const out = await guard.handle(blocked, ctx, async () => accepted);
    expect(out.ok).toBe(false);
  });

  it("LifecycleHook callbacks are all optional", async () => {
    const empty: LifecycleHook = {};
    const seen: number[] = [];
    const hook: LifecycleHook = { onEntry: (_r, e) => void seen.push(e.seq) };
    await hook.onEntry?.("r", entry);
    await empty.onClose?.("r");
    expect(seen).toEqual([1]);
  });

  it("AnchorAdapter publishes and verifies receipts", async () => {
    const anchor: AnchorAdapter = {
      name: "mem",
      async publish(digest): Promise<Receipt> {
        return { seq: 1, digest, anchor: "mem", proof: null };
      },
      async verify(receipt) {
        return receipt.anchor === "mem";
      },
    };
    expect(await anchor.verify(await anchor.publish("d"))).toBe(true);
  });
});
