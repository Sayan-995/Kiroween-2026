import { describe, expect, it } from "vitest";
import {
  ErrorCodes,
  PACKAGE_NAME,
  type ConflictRejection,
  type Context,
  type ErrorCode,
  type InitContext,
  type Rejection,
} from "./index.js";

describe("contracts", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/contracts");
  });

  it("defines exactly the required error codes, each equal to its key", () => {
    expect(Object.keys(ErrorCodes).sort()).toEqual(
      [
        "BAD_SIGNATURE",
        "CONFLICT",
        "DUPLICATE",
        "FORBIDDEN",
        "INVALID",
        "INVALID_SHAPE",
        "RATE_LIMITED",
        "UNKNOWN_FORMAT",
      ].sort(),
    );
    for (const [key, value] of Object.entries(ErrorCodes)) {
      expect(value).toBe(key);
    }
  });

  it("types rejections and contexts", () => {
    const code: ErrorCode = ErrorCodes.FORBIDDEN;
    const rejection: Rejection = { ok: false, code, message: "no" };
    const conflict: ConflictRejection = {
      ok: false,
      code: ErrorCodes.CONFLICT,
      message: "lost",
      winningSeq: 7,
    };
    const rng = { nextInt: () => 0 };
    const init: InitContext = { rng, time: 0 };
    const ctx: Context = {
      actor: "a",
      role: "member",
      seq: 1,
      time: 1,
      rng,
      conflict: { winningSeq: 7, paths: ["/x"] },
    };
    expect(rejection.code).toBe("FORBIDDEN");
    expect(conflict.winningSeq).toBe(7);
    expect(init.time).toBe(0);
    expect(ctx.conflict?.paths).toEqual(["/x"]);
  });
});
