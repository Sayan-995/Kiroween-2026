import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "./index.js";

describe("verify-cli", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/verify-cli");
  });
});
