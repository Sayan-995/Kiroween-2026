import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SMALL_40, createNobleHasher } from "../src/data/config/index.js";
import {
  createDefaultWallShapeRegistry,
  createDefaultZoneLayoutRegistry,
  createGenerator,
  type Generator,
} from "../src/data/generator/index.js";
import { createLayoutPrinter } from "../src/data/layout/index.js";
import { createAssetRegistry } from "../src/data/registry/registry.js";
import { createLayoutSchema } from "../src/data/schema/layout-schema.js";
import type { ArenaConfig } from "../src/ports/arena-config.js";

// Feature: showdown-arena-environment, Property 3: Generation is a pure function of Seed and config
// **Validates: Requirements 12.1, 12.2, 12.7, 13.5**

const hasher = createNobleHasher();
const registry = createAssetRegistry();
const printer = createLayoutPrinter();

/** A freshly created Generator that shares no state with any other. */
function freshGenerator(): Generator {
  return createGenerator({
    registry,
    hasher,
    layoutSchema: createLayoutSchema({ registry, hasher }),
    wallShapes: createDefaultWallShapeRegistry(),
    zoneLayouts: createDefaultZoneLayoutRegistry(),
  });
}

/** Printed Layout bytes, or the error codes when there is no Layout. */
function render(g: Generator, seed: number, config?: ArenaConfig): string {
  const r = g.generate(seed, config);
  if (!r.ok) return `error:${JSON.stringify(r.errors)}`;
  return printer.print(r.value);
}

const seedArb = fc.integer({ min: 0, max: 4_294_967_295 });
const shared = freshGenerator();

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Property 3: Generation is a pure function of Seed and config", () => {
  it("repeated calls, fresh generators and interleaved seeds give identical bytes (default preset)", () => {
    fc.assert(
      fc.property(seedArb, seedArb, (seed, other) => {
        const first = render(shared, seed);
        expect(first.startsWith("error:")).toBe(false);
        // Same Generator again, with an unrelated call in between.
        render(shared, other);
        expect(render(shared, seed)).toBe(first);
        // A separately created Generator.
        expect(render(freshGenerator(), seed)).toBe(first);
        // Omitting the config is the same as passing nothing different from the default.
        expect(render(freshGenerator(), seed, undefined)).toBe(first);
      }),
      { numRuns: 100 },
    );
  }, 1_200_000);

  it("is a pure function of Seed and config for a non-default preset", () => {
    fc.assert(
      fc.property(seedArb, seedArb, (seed, other) => {
        const a = render(shared, seed, SMALL_40);
        render(shared, other);
        expect(render(shared, seed, SMALL_40)).toBe(a);
        expect(render(freshGenerator(), seed, SMALL_40)).toBe(a);
      }),
      { numRuns: 20 },
    );
  }, 600_000);

  it("order of unrelated calls does not change any result", () => {
    fc.assert(
      fc.property(fc.uniqueArray(seedArb, { minLength: 2, maxLength: 3 }), (seeds) => {
        const forward = new Map<number, string>();
        const g1 = freshGenerator();
        for (const s of seeds) forward.set(s, render(g1, s));
        const g2 = freshGenerator();
        for (const s of [...seeds].reverse()) expect(render(g2, s)).toBe(forward.get(s));
      }),
      { numRuns: 15 },
    );
  }, 600_000);

  it("returns an error and no Layout for an invalid Seed or config", () => {
    for (const seed of [-1, 1.5, 4_294_967_296, Number.NaN, Number.POSITIVE_INFINITY]) {
      const r = shared.generate(seed);
      expect(r.ok).toBe(false);
      expect(render(freshGenerator(), seed)).toBe(render(shared, seed));
    }
    const bad = { ...SMALL_40, size: { width: 10, depth: 10 } } as ArenaConfig;
    expect(shared.generate(1, bad).ok).toBe(false);
  });

  it("does not read Math.random or Date.now during generation", () => {
    const seeds = [0, 1, 42, 4_294_967_295];
    const baseline = seeds.map((s) => render(freshGenerator(), s));
    const smallBaseline = render(freshGenerator(), 7, SMALL_40);

    vi.spyOn(Math, "random").mockImplementation(() => {
      throw new Error("Math.random used during generation");
    });
    vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("Date.now used during generation");
    });

    const g = freshGenerator();
    seeds.forEach((s, i) => expect(render(g, s)).toBe(baseline[i]));
    expect(render(g, 7, SMALL_40)).toBe(smallBaseline);
  }, 300_000);
});
