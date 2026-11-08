import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "./index.js";

describe("persistence-sqlite", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/persistence-sqlite");
  });
});
