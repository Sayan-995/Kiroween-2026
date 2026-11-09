import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "./index.js";

describe("conflict", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/conflict");
  });
});
