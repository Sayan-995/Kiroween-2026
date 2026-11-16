import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ARENA_GLB_PATH, exportArenaGlb } from "../scripts/lib/export-arena-glb.ts";
import { createMemoryFileSink } from "../src/render/fake-asset-loader.js";

describe("shipped arena.glb", () => {
  it("regenerating from the default Layout and showdown-60 gives bytes identical to the shipped file", async () => {
    const sink = createMemoryFileSink();
    const outcome = await exportArenaGlb(sink, ARENA_GLB_PATH);
    expect(outcome.ok ? [] : outcome.errors).toEqual([]);
    const regenerated = sink.files.get(ARENA_GLB_PATH);
    expect(regenerated).toBeDefined();
    expect(Buffer.from(regenerated as Uint8Array).equals(readFileSync(ARENA_GLB_PATH))).toBe(true);
  }, 300_000);
});
