import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "@syncengine/contracts";
import { WHITEBOARD_PACKAGE, CONTRACTS_PACKAGE } from "../src/index.js";
describe("whiteboard package scaffold", () => {
  it("resolves @syncengine/contracts correctly", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/contracts");
    expect(CONTRACTS_PACKAGE).toBe("@syncengine/contracts");
  });
  it("exports package metadata", () => {
    expect(WHITEBOARD_PACKAGE).toBe("@syncengine/whiteboard");
  });
});
