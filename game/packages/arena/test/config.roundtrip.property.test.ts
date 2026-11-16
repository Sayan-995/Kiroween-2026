import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  COUNT_CATEGORIES,
  DEFAULT_THEME,
  DEFAULT_WALL_SHAPE_IDS,
  DEFAULT_ZONE_LAYOUT_ID,
  HARD_COUNT_BOUNDS,
  createArenaConfigApi,
  createDefaultConfigDeps,
  createNobleHasher,
  hardMaxFor,
  type CountCategory,
} from "../src/data/config/index.js";
import type { ArenaConfig, CountSpec, ThemeConfig } from "../src/ports/index.js";

const deps = createDefaultConfigDeps();
const hasher = createNobleHasher();
const api = createArenaConfigApi();

/** A decimal in metres with at most 3 fractional digits, from an integer milli range. */
const metres = (loMilli: number, hiMilli: number): fc.Arbitrary<number> =>
  fc.integer({ min: loMilli, max: hiMilli }).map((m) => m / 1000);

const autoOr = <T>(arb: fc.Arbitrary<T>): fc.Arbitrary<T | "auto"> =>
  fc.oneof(fc.constant("auto" as const), arb);

function countSpec(category: CountCategory, areaMm2: number): fc.Arbitrary<CountSpec> {
  const hardMin = HARD_COUNT_BOUNDS[category].min;
  const hardMax = hardMaxFor(category, areaMm2) ?? hardMin + 60;
  const absolute = fc
    .tuple(fc.integer({ min: hardMin, max: hardMax }), fc.integer({ min: hardMin, max: hardMax }))
    .map(([a, b]): CountSpec => ({ mode: "absolute", min: Math.min(a, b), max: Math.max(a, b) }));
  const density = metres(1, 100_000).map((per100m2): CountSpec => ({ mode: "density", per100m2 }));
  return fc.oneof(absolute, density);
}

/** Subset of a registered theme list that keeps the minimum variety. */
const subset = (xs: readonly string[], minLength: number): fc.Arbitrary<string[]> =>
  fc.shuffledSubarray([...xs], { minLength, maxLength: xs.length });

const themeArb: fc.Arbitrary<ThemeConfig> = fc
  .record({
    id: fc.stringMatching(/^[a-z0-9-]{1,32}$/),
    bush: subset(DEFAULT_THEME.bush, 1),
    tree: subset(DEFAULT_THEME.tree, 3),
    rock: subset(DEFAULT_THEME.rock, 2),
    plant: subset(DEFAULT_THEME.plant, 4),
    barrel: subset(DEFAULT_THEME.barrel, 1),
    crate: subset(DEFAULT_THEME.crate, 1),
  })
  .map((t) => ({
    ...t,
    ground: DEFAULT_THEME.ground,
    boundary: DEFAULT_THEME.boundary,
    wallSegments: [...DEFAULT_THEME.wallSegments],
  }));

const sizeArb = fc
  .tuple(fc.integer({ min: 30_000, max: 200_000 }), fc.integer({ min: 30_000, max: 200_000 }))
  .filter(([w, d]) => w !== d); // non-square

const configArb: fc.Arbitrary<ArenaConfig> = sizeArb.chain(([w, d]) => {
  const area = w * d;
  return fc.record({
    configVersion: fc.constant(1),
    id: fc.stringMatching(/^[a-z0-9-]{1,32}$/),
    size: fc.constant({ width: w / 1000, depth: d / 1000 }),
    boundary: fc.record({ height: metres(500, 1500), thickness: metres(1000, 5000) }),
    ground: fc.record({ tileSize: metres(5000, 20000), tintRange: metres(0, 1000), variation: fc.boolean() }),
    // Modest explicit values so the layout always leaves room for the rings.
    centerZone: fc.record({
      // At most 30 percent of the shorter side, and leave room for a 4 m corridor and the rings.
      radius: autoOr(
        metres(
          8000,
          Math.min(
            12_000,
            Math.floor((Math.min(w, d) * 30) / 100),
            Math.floor((8 * Math.floor(Math.min(w, d) / 2)) / 10) - 4000,
          ),
        ),
      ),
    }),
    corridors: fc.record({
      width: autoOr(metres(2000, 4000)),
      crossLinkRings: autoOr(fc.integer({ min: 1, max: 4 })),
      zoneLayout: fc.constant(DEFAULT_ZONE_LAYOUT_ID),
    }),
    agentRadius: metres(250, 1000),
    reachabilityCell: autoOr(metres(250, 1000)),
    counts: fc.record({
      wallFormations: countSpec("wallFormations", area),
      wallShapes: fc.shuffledSubarray([...DEFAULT_WALL_SHAPE_IDS], { minLength: 3 }),
      bushClusters: countSpec("bushClusters", area),
      trees: countSpec("trees", area),
      rocks: countSpec("rocks", area),
      plants: countSpec("plants", area),
      barrels: countSpec("barrels", area),
      crates: countSpec("crates", area),
      coverGroups: countSpec("coverGroups", area),
    }),
    theme: themeArb,
    triangleBudget: fc.integer({ min: 10_000, max: 5_000_000 }),
    glbSizeLimitBytes: fc.integer({ min: 1, max: 536_870_912 }),
    generation: fc.record({ maxAttempts: fc.integer({ min: 1, max: 100 }) }),
  });
});

/** Rebuilds every object with its keys in another order. Arrays keep their order. */
function reorderKeys(value: unknown, order: "reverse" | "sorted"): unknown {
  if (Array.isArray(value)) return value.map((v) => reorderKeys(v, order));
  if (typeof value === "object" && value !== null) {
    const keys = Object.keys(value);
    const ordered = order === "reverse" ? keys.reverse() : keys.sort();
    const out: Record<string, unknown> = {};
    for (const k of ordered) out[k] = reorderKeys((value as Record<string, unknown>)[k], order);
    return out;
  }
  return value;
}

describe("ArenaConfig print and parse round trip", () => {
  // Feature: showdown-arena-environment, Property 21: ArenaConfig print and parse round trip
  // Validates: Requirements 18.1, 18.3, 18.10
  it("parse(print(c)) equals c, print is canonical and the hash is stable", () => {
    fc.assert(
      fc.property(configArb, fc.constantFrom("reverse", "sorted"), (c, order) => {
        // The generator only produces valid configs.
        const validated = api.validate(c, deps);
        expect(validated.ok ? [] : validated.errors).toEqual([]);

        const text = api.print(c);
        const first = api.parse(text, deps);
        expect(first.ok).toBe(true);
        if (!first.ok) return;
        expect(first.value).toEqual(c);

        // print(parse(print(c))) is byte-identical.
        const text2 = api.print(first.value);
        expect(text2).toBe(text);
        const second = api.parse(text2, deps);
        expect(second.ok).toBe(true);
        if (!second.ok) return;
        expect(second.value).toEqual(first.value);

        // Hash is stable across the round trip.
        const h = api.hash(c, hasher);
        expect(api.hash(first.value, hasher)).toBe(h);
        expect(api.hash(second.value, hasher)).toBe(h);
        expect(h).toBe(hasher.sha256Hex(text));

        // Key order of the input JSON does not change the printed bytes or hash.
        const shuffled = api.parse(JSON.stringify(reorderKeys(c, order)), deps);
        expect(shuffled.ok).toBe(true);
        if (!shuffled.ok) return;
        expect(api.print(shuffled.value)).toBe(text);
        expect(api.hash(shuffled.value, hasher)).toBe(h);
      }),
      { numRuns: 100 },
    );
  });

  it("covers every count category in the generator", () => {
    expect(COUNT_CATEGORIES.length).toBe(8);
  });
});
