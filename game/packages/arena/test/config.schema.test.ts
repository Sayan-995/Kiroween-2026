import { describe, expect, it } from "vitest";
import {
  COUNT_CATEGORIES,
  LARGE_100,
  PRESETS,
  SHOWDOWN_60,
  SMALL_40,
  createArenaConfigApi,
  createDefaultConfigDeps,
  createNobleHasher,
  hardMaxFor,
  validateConfig,
} from "../src/data/config/index.js";
import { ASSET_ENTRIES } from "../src/data/registry/entries.js";
import { createAssetRegistry } from "../src/data/registry/registry.js";
import type { AssetEntry } from "../src/data/registry/types.js";
import type { ArenaConfig } from "../src/ports/index.js";

const deps = createDefaultConfigDeps();
const hasher = createNobleHasher();
const api = createArenaConfigApi();

// Loose JSON shape so tests can break any field on purpose.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Mutable = Record<string, any>;

/** Deep mutable copy of a preset with a patch applied. */
function patched(fn: (c: Mutable) => void, base: ArenaConfig = SHOWDOWN_60): ArenaConfig {
  const c = JSON.parse(JSON.stringify(base)) as Mutable;
  fn(c);
  return c as ArenaConfig;
}

/** Density-based config of the given size, so counts always clamp into the hard bounds. */
function sized(width: number, depth: number): ArenaConfig {
  return patched((c) => {
    c.size = { width, depth };
  }, SMALL_40);
}

function errorsOf(input: unknown, d = deps): { code: string; path: string }[] {
  const r = validateConfig(input, d);
  return r.ok ? [] : r.errors.map((e) => ({ code: e.code, path: e.path }));
}

const abs = (min: number, max: number) => ({ mode: "absolute", min, max });

describe("every error code has a trigger and a JSON path", () => {
  const cases: [code: string, path: string, mutate: (c: Mutable) => void][] = [
    ["unsupported-config-version", "configVersion", (c) => { c.configVersion = 2; }],
    ["field-missing", "agentRadius", (c) => { delete c.agentRadius; }],
    ["unknown-field", "bogus", (c) => { c.bogus = true; }],
    ["invalid-type", "size.width", (c) => { c.size.width = "60"; }],
    ["invalid-id", "id", (c) => { c.id = "Not Valid"; }],
    ["decimal-precision", "size.width", (c) => { c.size.width = 60.0001; }],
    ["size-out-of-range", "size.depth", (c) => { c.size.depth = 201; }],
    ["tile-size-out-of-range", "ground.tileSize", (c) => { c.ground.tileSize = 21; }],
    ["tint-range-out-of-range", "ground.tintRange", (c) => { c.ground.tintRange = -0.1; }],
    ["boundary-out-of-range", "boundary.height", (c) => { c.boundary.height = 0.4; }],
    ["boundary-out-of-range", "boundary.thickness", (c) => { c.boundary.thickness = 5.5; }],
    ["centre-radius-out-of-range", "centerZone.radius", (c) => { c.centerZone.radius = 7.999; }],
    ["corridor-width-out-of-range", "corridors.width", (c) => { c.corridors.width = 12.5; }],
    ["cross-link-rings-out-of-range", "corridors.crossLinkRings", (c) => { c.corridors.crossLinkRings = 5; }],
    ["agent-radius-out-of-range", "agentRadius", (c) => { c.agentRadius = 0.2; }],
    ["reachability-cell-out-of-range", "reachabilityCell", (c) => { c.reachabilityCell = 2; }],
    ["unknown-zone-layout", "corridors.zoneLayout", (c) => { c.corridors.zoneLayout = "spiral"; }],
    [
      "layout-too-tight",
      "corridors",
      (c) => {
        c.size = { width: 30, depth: 30 };
        c.counts = SMALL_40.counts;
        c.centerZone.radius = 9;
        c.corridors.width = 12;
      },
    ],
    ["count-range-inverted", "counts.trees", (c) => { c.counts.trees = abs(30, 20); }],
    ["count-below-hard-minimum", "counts.rocks.min", (c) => { c.counts.rocks = abs(1, 14); }],
    ["count-above-hard-maximum", "counts.plants.max", (c) => { c.counts.plants = abs(80, 501); }],
    ["density-out-of-range", "counts.trees.per100m2", (c) => { c.counts.trees = { mode: "density", per100m2: 100.001 }; }],
    ["unknown-wall-shape", "counts.wallShapes[3]", (c) => { c.counts.wallShapes[3] = "spiral"; }],
    ["too-few-wall-shapes", "counts.wallShapes", (c) => { c.counts.wallShapes = ["straight", "L"]; }],
    ["unknown-asset", "theme.bush[0]", (c) => { c.theme.bush[0] = "nature/Nope"; }],
    ["asset-kind-mismatch", "theme.barrel[0]", (c) => { c.theme.barrel[0] = "kenney/crate"; }],
    ["theme-variety", "theme.tree", (c) => { c.theme.tree = ["nature/Pine_1", "nature/Pine_1", "nature/Pine_1"]; }],
    ["budget-out-of-range", "triangleBudget", (c) => { c.triangleBudget = 9_999; }],
    ["budget-out-of-range", "triangleBudget", (c) => { c.triangleBudget = 5_000_001; }],
    ["size-limit-out-of-range", "glbSizeLimitBytes", (c) => { c.glbSizeLimitBytes = 536_870_913; }],
    ["max-attempts-out-of-range", "generation.maxAttempts", (c) => { c.generation.maxAttempts = 101; }],
  ];

  it.each(cases)("%s at %s", (code, path, mutate) => {
    expect(errorsOf(patched(mutate))).toContainEqual({ code, path });
  });

  it("reports invalid-json for unparsable text", () => {
    const r = api.parse("{", deps);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.code)).toEqual(["invalid-json"]);
  });

  it("reports wall-segment-ratio when the longest segment is under twice the shortest", () => {
    const entries: AssetEntry[] = ASSET_ENTRIES.map((e) =>
      (e.id === "terrain/wall-seg-4" || e.id === "terrain/wall-seg-2") && e.footprintHint?.type === "rect"
        ? { ...e, footprintHint: { ...e.footprintHint, halfWMm: 900 } }
        : e,
    );
    const custom = { ...deps, registry: createAssetRegistry(entries) };
    expect(errorsOf(SHOWDOWN_60, custom)).toContainEqual({ code: "wall-segment-ratio", path: "theme.wallSegments" });
    expect(errorsOf(SHOWDOWN_60).map((e) => e.code)).not.toContain("wall-segment-ratio");
  });

  it("returns the complete list and no config when several faults exist", () => {
    const r = validateConfig(
      patched((c) => {
        c.size.width = 10;
        c.triangleBudget = 1;
        c.counts.trees = abs(30, 20);
      }),
      deps,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.map((e) => e.code).sort()).toEqual(["budget-out-of-range", "count-range-inverted", "size-out-of-range"]);
      expect(r.errors.every((e) => e.message.length > 0)).toBe(true);
    }
  });

  it("accepts the boundaries of the numeric ranges", () => {
    const ok = patched((c) => {
      c.boundary = { height: 1.5, thickness: 5 };
      c.ground.tileSize = 5;
      c.ground.tintRange = 1;
      c.agentRadius = 1;
      c.reachabilityCell = 1;
      c.corridors.width = 2;
      c.corridors.crossLinkRings = 4;
      c.triangleBudget = 5_000_000;
      c.glbSizeLimitBytes = 536_870_912;
      c.generation.maxAttempts = 100;
    });
    expect(errorsOf(ok)).toEqual([]);
  });
});

describe("size bounds (requirement 18.2)", () => {
  it.each([
    [30, 30],
    [200, 200],
    [30, 200],
    [200, 30],
    [45.5, 120.125],
  ])("accepts %f x %f m", (w, d) => {
    expect(errorsOf(sized(w, d))).toEqual([]);
  });

  it.each([
    ["width 29.999", 29.999, 60],
    ["width 200.001", 200.001, 60],
    ["depth 29.999", 60, 29.999],
    ["depth 200.001", 60, 200.001],
  ])("rejects %s", (label, w, d) => {
    const path = label.startsWith("width") ? "size.width" : "size.depth";
    expect(errorsOf(sized(w, d))).toContainEqual({ code: "size-out-of-range", path });
  });

  it("rejects both sides at once with two errors", () => {
    const sizeErrors = errorsOf(sized(29.999, 200.001)).filter((e) => e.code === "size-out-of-range");
    expect(sizeErrors.map((e) => e.path)).toEqual(["size.width", "size.depth"]);
  });

  it("rejects more than three fractional digits", () => {
    expect(errorsOf(sized(60.0001, 60))).toContainEqual({ code: "decimal-precision", path: "size.width" });
  });
});

describe("presets with pinned hashes (requirement 18.3)", () => {
  const PINNED: Record<string, string> = {
    "showdown-60": "3ca77bdf3688f4c282a37af99f6d90bc419c41d3f3d26f91c41f71c3a59b31a3",
    "small-40": "066a9de4d721c43f3e82786c06577021eef793f5bb8b26c20874e607975ec03a",
    "large-100": "bc7d3f77163b1e3dfe276cc9d72388e19ee6380a86f71587ad7a24fc5bbce406",
  };

  it.each(PRESETS.map((p) => [p.id, p] as const))("%s passes the schema and keeps its hash", (id, preset) => {
    expect(validateConfig(preset, deps).ok).toBe(true);
    expect(api.hash(preset, hasher)).toBe(PINNED[id]);
    expect(api.resolve(preset, hasher).configHash).toBe(PINNED[id]);
  });

  it("changes the hash when any single field changes", () => {
    const base = api.hash(SHOWDOWN_60, hasher);
    expect(api.hash(patched((c) => { c.size.width = 61; }), hasher)).not.toBe(base);
    expect(api.hash(patched((c) => { c.counts.trees = abs(24, 25); }), hasher)).not.toBe(base);
  });
});

describe("resolver table (requirement 18.6)", () => {
  interface Row {
    side: number;
    radius: number;
    rings: number;
    offsets: number[];
    tiles: number;
  }
  const rows: Row[] = [
    { side: 30, radius: 8000, rings: 1, offsets: [12000], tiles: 3 },
    { side: 40, radius: 8000, rings: 1, offsets: [16000], tiles: 4 },
    { side: 60, radius: 9000, rings: 1, offsets: [24000], tiles: 6 },
    { side: 100, radius: 15000, rings: 2, offsets: [29500, 40000], tiles: 10 },
    { side: 200, radius: 30000, rings: 3, offsets: [49333, 64666, 80000], tiles: 20 },
  ];

  it.each(rows)("resolves $side x $side m", ({ side, radius, rings, offsets, tiles }) => {
    const cfg = sized(side, side);
    expect(validateConfig(cfg, deps).ok).toBe(true);
    const r = api.resolve(cfg, hasher);
    expect(r.widthMm).toBe(side * 1000);
    expect(r.halfWidthMm).toBe(side * 500);
    expect(r.areaMm2).toBe(side * side * 1_000_000);
    expect(r.centerRadiusMm).toBe(radius);
    expect(r.corridorWidthMm).toBe(4000);
    expect(r.crossLinkRings).toBe(rings);
    expect([...r.ringOffsetsMm]).toEqual(offsets);
    expect(r.tileColumns).toBe(tiles);
    expect(r.tileRows).toBe(tiles);
    expect(r.reachabilityCellMm).toBe(250);
    expect(r.spatialCellMm).toBe(2000);
    // Cross-link rings sit beyond the centre plus corridor and inside 80 percent of the half side.
    for (const o of r.ringOffsetsMm) {
      expect(o).toBeGreaterThanOrEqual(r.centerRadiusMm + r.corridorWidthMm);
      expect(o).toBeLessThanOrEqual((8 * r.halfWidthMm) / 10);
    }
  });

  it("resolves a non-square arena from each side separately", () => {
    const r = api.resolve(sized(30, 200), hasher);
    expect(r.tileColumns).toBe(3);
    expect(r.tileRows).toBe(20);
    expect(r.centerRadiusMm).toBe(8000);
    expect(r.crossLinkRings).toBe(1);
  });

  it("uses explicit centre radius, corridor width and ring count as given", () => {
    const cfg = patched((c) => {
      c.centerZone.radius = 12.5;
      c.corridors = { ...c.corridors, width: 6, crossLinkRings: 2 };
    });
    const r = api.resolve(cfg, hasher);
    expect(r.centerRadiusMm).toBe(12500);
    expect(r.corridorWidthMm).toBe(6000);
    expect(r.crossLinkRings).toBe(2);
    expect(r.ringOffsetsMm).toHaveLength(2);
  });
});

describe("density maxima (requirements 18.7, 18.8)", () => {
  const dense = (side: number, per100m2: number): ArenaConfig =>
    patched((c) => {
      c.size = { width: side, depth: side };
      for (const cat of COUNT_CATEGORIES) c.counts[cat] = { mode: "density", per100m2 };
    });

  it("accepts 100 per 100 m2 and rejects 0 and 100.001", () => {
    expect(errorsOf(dense(60, 100))).toEqual([]);
    expect(errorsOf(dense(60, 0)).map((e) => e.code)).toContain("density-out-of-range");
    expect(errorsOf(dense(60, 100.001)).map((e) => e.code)).toContain("density-out-of-range");
  });

  it("clamps every capped category to its hard maximum at 30 x 30 m", () => {
    const r = api.resolve(dense(30, 100), hasher);
    expect(r.counts.wallFormations).toEqual({ min: 10, max: 10 });
    expect(r.counts.bushClusters).toEqual({ min: 3, max: 3 });
    expect(r.counts.trees).toEqual({ min: 50, max: 50 });
    expect(r.counts.rocks).toEqual({ min: 38, max: 38 });
    expect(r.counts.plants).toEqual({ min: 125, max: 125 });
    // Uncapped categories follow the density: 100 x 900 m2 / 100 m2 = 900.
    expect(r.counts.barrels).toEqual({ min: 900, max: 900 });
    expect(r.counts.crates).toEqual({ min: 900, max: 900 });
    expect(r.counts.coverGroups).toEqual({ min: 900, max: 900 });
  });

  it("clamps up to the hard minimum at the smallest density", () => {
    const r = api.resolve(
      patched((c) => {
        c.size = { width: 30, depth: 30 };
        for (const cat of COUNT_CATEGORIES) c.counts[cat] = { mode: "density", per100m2: 0.001 };
      }),
      hasher,
    );
    expect(r.counts.wallFormations.min).toBe(3);
    expect(r.counts.bushClusters.min).toBe(3);
    expect(r.counts.trees.min).toBe(10);
    expect(r.counts.rocks.min).toBe(2);
    expect(r.counts.plants.min).toBe(4);
    expect(r.counts.barrels.min).toBe(2);
    expect(r.counts.coverGroups.min).toBe(2);
  });

  it("scales the hard maximum with the area, rounding up", () => {
    const area = (side: number) => side * side * 1_000_000;
    expect(hardMaxFor("wallFormations", area(30))).toBe(10);
    expect(hardMaxFor("bushClusters", area(30))).toBe(3);
    expect(hardMaxFor("trees", area(60))).toBe(200);
    expect(hardMaxFor("plants", area(200))).toBe(Math.ceil((500 * 40_000) / 3600));
    expect(hardMaxFor("barrels", area(200))).toBeUndefined();
    expect(hardMaxFor("coverGroups", area(200))).toBeUndefined();
  });
});

describe("largest density product stays exact (requirement 18.7)", () => {
  it("is below Number.MAX_SAFE_INTEGER at the largest density and size", () => {
    const perMilli = 100_000; // 100 per 100 m2 as an integer
    const product = perMilli * 200_000 * 200_000;
    expect(product).toBe(4e15);
    expect(product).toBeLessThan(Number.MAX_SAFE_INTEGER);
    expect(Number.isSafeInteger(product)).toBe(true);
  });

  it("resolves the largest density at 200 x 200 m to exact integers", () => {
    const cfg = patched((c) => {
      c.size = { width: 200, depth: 200 };
      for (const cat of COUNT_CATEGORIES) c.counts[cat] = { mode: "density", per100m2: 100 };
    });
    expect(validateConfig(cfg, deps).ok).toBe(true);
    const r = api.resolve(cfg, hasher);
    for (const cat of COUNT_CATEGORIES) {
      expect(Number.isSafeInteger(r.counts[cat].min)).toBe(true);
    }
    // 100 per 100 m2 over 40,000 m2 is 40,000, clamped by the cap where one exists.
    expect(r.counts.barrels).toEqual({ min: 40000, max: 40000 });
    expect(r.counts.trees.max).toBe(Math.ceil((200 * 40_000) / 3600));
    expect(r.counts.wallFormations.max).toBe(Math.ceil((40 * 40_000) / 3600));
  });

  it("keeps the same arithmetic exact for the large-100 preset", () => {
    const r = api.resolve(LARGE_100, hasher);
    expect(r.counts.plants).toEqual({ min: 120, max: 120 });
  });
});
