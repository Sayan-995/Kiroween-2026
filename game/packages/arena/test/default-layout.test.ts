import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SHOWDOWN_60 } from "../src/data/config/index.js";
import { DEFAULT_SEED, generateDefaultLayoutText } from "../src/data/generator/default-layout.js";
import { createLayoutParser } from "../src/data/layout/index.js";
import { layoutSchema, validLayout } from "./support/valid-layout.js";

const shippedPath = resolve(dirname(fileURLToPath(import.meta.url)), "../data/default-layout.json");

describe("default Layout", () => {
  it("regenerating from the default Seed and showdown-60 gives bytes identical to the shipped file", () => {
    const shipped = readFileSync(shippedPath);
    const regenerated = Buffer.from(generateDefaultLayoutText(), "utf8");
    expect(DEFAULT_SEED).toBe(20261031);
    expect(regenerated.equals(shipped)).toBe(true);
  }, 60_000);

  it("the shipped file parses and passes the whole rule chain", () => {
    const parsed = createLayoutParser().parse(readFileSync(shippedPath, "utf8"));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(layoutSchema.validate(parsed.value, SHOWDOWN_60)).toEqual([]);
  });
});

describe("hand-authored Layout", () => {
  it("is accepted by the schema without calling the Generator", () => {
    expect(layoutSchema.validate(validLayout(), SHOWDOWN_60)).toEqual([]);
  });
});
