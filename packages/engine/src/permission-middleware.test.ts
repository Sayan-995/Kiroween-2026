import { ErrorCodes } from "@syncengine/contracts";
import type { Outcome, SignedAction } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { MiddlewareChain } from "./middleware-chain.js";
import { PermissionCheck, isAllowed, type Permissions } from "./permission-middleware.js";

const accepted = { ok: true, entry: { seq: 1 } } as unknown as Outcome;
const envOf = (type: string) => ({ action: { type } }) as unknown as SignedAction;

function send(permissions: Permissions, role: string, type: string) {
  const chain = new MiddlewareChain([new PermissionCheck(permissions)]);
  return chain.run(envOf(type), { room: "r", actor: "a", role, time: 0 }, async () => accepted);
}

describe("PermissionCheck", () => {
  const policy: Permissions = {
    admin: ["*"],
    member: ["post", "edit"],
    viewer: [],
  };

  it("allows listed action types and passes through to the terminal", async () => {
    expect(await send(policy, "member", "post")).toBe(accepted);
  });

  it("rejects unlisted types with FORBIDDEN and details", async () => {
    expect(await send(policy, "member", "delete")).toMatchObject({
      ok: false,
      code: ErrorCodes.FORBIDDEN,
      details: { role: "member", type: "delete" },
    });
    expect(await send(policy, "viewer", "post")).toMatchObject({ ok: false, code: ErrorCodes.FORBIDDEN });
  });

  it("supports a wildcard for all actions", async () => {
    expect(await send(policy, "admin", "anything")).toBe(accepted);
  });

  it("denies unknown roles unless a wildcard role entry exists", async () => {
    expect(await send(policy, "ghost", "post")).toMatchObject({ ok: false, code: ErrorCodes.FORBIDDEN });
    expect(await send({ "*": ["read"] }, "ghost", "read")).toBe(accepted);
    expect(await send({ "*": ["read"] }, "ghost", "write")).toMatchObject({ ok: false });
  });

  it("does not treat inherited object keys as roles or granted types", async () => {
    expect(isAllowed({}, "constructor", "post")).toBe(false);
    expect(isAllowed({ member: ["post"] }, "toString", "post")).toBe(false);
    expect(isAllowed({ member: [] }, "member", "toString")).toBe(false);
  });

  it("does not call next when rejecting", async () => {
    let called = false;
    const chain = new MiddlewareChain([new PermissionCheck({})]);
    await chain.run(envOf("x"), { room: "r", actor: "a", role: "member", time: 0 }, async () => {
      called = true;
      return accepted;
    });
    expect(called).toBe(false);
  });
});
