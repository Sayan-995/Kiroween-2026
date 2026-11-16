import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRESET,
  LARGE_100,
  PRESETS,
  SHOWDOWN_60,
  SMALL_40,
  createArenaConfigApi,
  createDefaultConfigDeps,
  createNobleHasher,
  validateConfig,
} from "../src/data/config/index.js";
import type { ArenaConfig } from "../src/ports/index.js";

const deps = createDefaultConfigDeps();
const hasher = createNobleHasher();
const api = createArenaConfigApi();

/** Deep mutable copy with a patch applied through a callback. */
function patched(fn: (c: any) => void): unknown {
  const c = JSON.parse(JSON.stringify(SHOWDOWN_60));
  fn(c);
  return c;
}

function codes(input: unknown): { code: string; path: string }[] {
  const r = validateConfig(input, deps);
  return r.ok ? [] : r.errors.map((e) => ({ code: e.code, path: e.path }));
}

describe("presets", () => {
  it("pass the schema and are frozen", () => {
    for (const p of PRESETS) {
      expect(validateConfig(p, deps).ok).toBe(true);
      expect(Object.isFrozen(p)).toBe(true);
      expect(Object.isFrozen(p.counts)).toBe(true);
    }
    expect(DEFAULT_PRESET).toBe(SHOWDOWN_60);
  });

  it("resolve showdown-60 to the documented defaults", () => {
    const r = api.resolve(SHOWDOWN_60, hasher);
    expect(r.halfWidthMm).toBe(30000);
    expect(r.areaMm2).toBe(3_600_000_000);
    expect(r.centerRadiusMm).toBe(9000);
    expect(r.corridorWidthMm).toBe(4000);
    expect(r.crossLinkRings).toBe(1);
    expect(r.ringOffsetsMm).toEqual([24000]);
    expect(r.tileColumns).toBe(6);
    expect(r.tileRows).toBe(6);
    expect(r.reachabilityCellMm).toBe(250);
    expect(r.spatialCellMm).toBe(2000);
    expect(r.counts.wallFormations).toEqual({ min: 10, max: 14 });
    expect(r.configHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("resolve large-100 with 15 m centre, 2 rings and density counts", () => {
    const r = api.resolve(LARGE_100, hasher);
    expect(r.centerRadiusMm).toBe(15000);
    expect(r.crossLinkRings).toBe(2);
    expect(r.counts.trees).toEqual({ min: 45, max: 45 });
    expect(r.counts.bushClusters).toEqual({ min: 12, max: 12 });
  });

  it("resolve small-40 density counts with clamping to the hard minimum", () => {
    const r = api.resolve(SMALL_40, hasher);
    expect(r.counts.trees).toEqual({ min: 16, max: 16 });
    expect(r.counts.wallFormations.min).toBe(6);
    expect(r.counts.coverGroups.min).toBe(4);
  });
});

describe("hash and printer", () => {
  it("prints canonical text and the hash is SHA-256 of it", () => {
    const text = api.print(SHOWDOWN_60);
    expect(text.startsWith('{"configVersion":1,"id":"showdown-60","size":{"width":60,"depth":60}')).toBe(true);
    expect(text).toContain('"tintRange":0.1');
    expect(text).toContain('"agentRadius":0.5');
    expect(api.hash(SHOWDOWN_60, hasher)).toBe(hasher.sha256Hex(text));
    // Known SHA-256 vector.
    expect(hasher.sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("does not depend on input key order and round-trips through parse", () => {
    const text = api.print(SHOWDOWN_60);
    const reversed = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(text)).reverse()));
    const a = api.parse(reversed, deps);
    expect(a.ok).toBe(true);
    if (a.ok) expect(api.print(a.value)).toBe(text);
  });

  it("gives different hashes for different configs", () => {
    expect(api.hash(SHOWDOWN_60, hasher)).not.toBe(api.hash(SMALL_40, hasher));
  });
});

describe("validation", () => {
  it("accepts non-square sizes at the limits", () => {
    const c = patched((x) => {
      x.size = { width: 30, depth: 200 };
    }) as ArenaConfig;
    // 200 m depth raises the trees maximum, so counts stay valid.
    expect(validateConfig(c, deps).ok).toBe(true);
  });

  it("rejects bad json and reports every error without stopping", () => {
    expect(api.parse("{nope", deps)).toMatchObject({ ok: false, errors: [{ code: "invalid-json" }] });
    const errs = codes(
      patched((x) => {
        x.size.width = 29;
        x.size.depth = 200.0005;
        x.boundary.height = 2;
        x.boundary.thickness = 0.5;
        x.ground.tileSize = 4;
        x.ground.tintRange = 1.5;
        x.agentRadius = 2;
        x.triangleBudget = 5;
        x.glbSizeLimitBytes = 999_999_999;
        x.corridors.zoneLayout = "nope";
        x.configVersion = 2;
      }),
    );
    const got = errs.map((e) => e.code);
    for (const code of [
      "size-out-of-range",
      "decimal-precision",
      "boundary-out-of-range",
      "tile-size-out-of-range",
      "tint-range-out-of-range",
      "agent-radius-out-of-range",
      "budget-out-of-range",
      "size-limit-out-of-range",
      "unknown-zone-layout",
      "unsupported-config-version",
    ]) {
      expect(got).toContain(code);
    }
    expect(errs).toContainEqual({ code: "size-out-of-range", path: "size.width" });
    expect(errs).toContainEqual({ code: "decimal-precision", path: "size.depth" });
  });

  it("reports structure errors: missing, unknown and wrong type", () => {
    const errs = codes(
      patched((x) => {
        delete x.agentRadius;
        delete x.centerZone.radius;
        x.extra = 1;
        x.id = 5;
      }),
    );
    expect(errs).toContainEqual({ code: "field-missing", path: "agentRadius" });
    expect(errs).toContainEqual({ code: "field-missing", path: "centerZone.radius" });
    expect(errs).toContainEqual({ code: "unknown-field", path: "extra" });
    expect(errs).toContainEqual({ code: "invalid-type", path: "id" });
  });

  it("checks centre radius, corridor width and layout-too-tight", () => {
    expect(codes(patched((x) => { x.centerZone.radius = 7; }))).toContainEqual({ code: "centre-radius-out-of-range", path: "centerZone.radius" });
    expect(codes(patched((x) => { x.centerZone.radius = 18.5; }))).toContainEqual({ code: "centre-radius-out-of-range", path: "centerZone.radius" });
    expect(codes(patched((x) => { x.centerZone.radius = 18; })).map((e) => e.code)).not.toContain("centre-radius-out-of-range");
    expect(codes(patched((x) => { x.corridors.width = 1; }))).toContainEqual({ code: "corridor-width-out-of-range", path: "corridors.width" });
    expect(codes(patched((x) => { x.corridors.width = 13; }))).toContainEqual({ code: "corridor-width-out-of-range", path: "corridors.width" });
    // 30 m arena: 8 + 4 is exactly tight; a 12 m corridor with 9 m radius is too tight.
    const tight = codes(
      patched((x) => {
        x.size = { width: 30, depth: 30 };
        x.centerZone.radius = 9;
        x.corridors.width = 12;
        x.counts.trees = { mode: "absolute", min: 10, max: 10 };
      }),
    );
    expect(tight.map((e) => e.code)).toContain("layout-too-tight");
    expect(codes(patched((x) => { x.size = { width: 30, depth: 30 }; x.counts.trees = { mode: "absolute", min: 10, max: 10 }; x.counts.rocks = { mode: "absolute", min: 3, max: 3 }; x.counts.plants = { mode: "absolute", min: 5, max: 5 }; x.counts.wallFormations = { mode: "absolute", min: 3, max: 6 }; x.counts.bushClusters = { mode: "absolute", min: 3, max: 3 }; })).map((e) => e.code)).toEqual([]);
  });

  it("checks count ranges and hard bounds", () => {
    const errs = codes(
      patched((x) => {
        x.counts.wallFormations = { mode: "absolute", min: 12, max: 5 };
        x.counts.bushClusters = { mode: "absolute", min: 2, max: 13 };
        x.counts.trees = { mode: "absolute", min: 10, max: 201 };
        x.counts.crates = { mode: "absolute", min: 1, max: 1 };
        x.counts.coverGroups = { mode: "density", per100m2: 0 };
      }),
    );
    expect(errs).toContainEqual({ code: "count-range-inverted", path: "counts.wallFormations" });
    expect(errs).toContainEqual({ code: "count-below-hard-minimum", path: "counts.bushClusters.min" });
    expect(errs).toContainEqual({ code: "count-above-hard-maximum", path: "counts.bushClusters.max" });
    expect(errs).toContainEqual({ code: "count-above-hard-maximum", path: "counts.trees.max" });
    expect(errs).toContainEqual({ code: "count-below-hard-minimum", path: "counts.crates.min" });
    expect(errs).toContainEqual({ code: "density-out-of-range", path: "counts.coverGroups.per100m2" });
  });

  it("scales the hard maximum with the arena area", () => {
    // 30 x 30: area 900 m2, bush cluster maximum is 3.
    const c = patched((x) => {
      x.size = { width: 30, depth: 30 };
      x.counts.bushClusters = { mode: "absolute", min: 3, max: 4 };
    });
    expect(codes(c)).toContainEqual({ code: "count-above-hard-maximum", path: "counts.bushClusters.max" });
  });

  it("checks theme assets, kinds, variety and wall ratio with paths", () => {
    const errs = codes(
      patched((x) => {
        x.theme.tree[2] = "nature/Missing";
        x.theme.rock[0] = "kenney/crate";
        x.theme.ground = "terrain/boundary";
        x.theme.plant = ["nature/Plant_1"];
        x.theme.wallSegments = ["terrain/wall-seg-1", "terrain/wall-seg-2", "terrain/wall-seg-1"];
      }),
    );
    expect(errs).toContainEqual({ code: "unknown-asset", path: "theme.tree[2]" });
    expect(errs).toContainEqual({ code: "asset-kind-mismatch", path: "theme.rock[0]" });
    expect(errs).toContainEqual({ code: "asset-kind-mismatch", path: "theme.ground" });
    expect(errs).toContainEqual({ code: "theme-variety", path: "theme.plant" });
    expect(errs).toContainEqual({ code: "theme-variety", path: "theme.wallSegments" });
    const ratio = codes(
      patched((x) => {
        x.theme.wallSegments = ["terrain/wall-seg-1", "terrain/wall-seg-2", "terrain/wall-seg-2"];
      }),
    );
    // seg-1 is 1 m and seg-2 is 2 m, the ratio is exactly 2, so only variety fails.
    expect(ratio.map((e) => e.code)).not.toContain("wall-segment-ratio");
  });

  it("checks wall shapes against the injected id set", () => {
    const errs = codes(
      patched((x) => {
        x.counts.wallShapes = ["straight", "zigzag"];
      }),
    );
    expect(errs).toContainEqual({ code: "unknown-wall-shape", path: "counts.wallShapes[1]" });
    expect(errs).toContainEqual({ code: "too-few-wall-shapes", path: "counts.wallShapes" });
    const custom = { ...deps, wallShapes: new Set(["straight", "zigzag", "L"]) };
    const ok = validateConfig(patched((x) => { x.counts.wallShapes = ["straight", "zigzag", "L"]; }), custom);
    expect(ok.ok).toBe(true);
  });
});

describe("resolve integer arithmetic", () => {
  it("gives integers everywhere for odd sizes and densities", () => {
    const cfg = JSON.parse(JSON.stringify(SMALL_40));
    cfg.size = { width: 137.123, depth: 91.5 };
    cfg.counts.trees = { mode: "density", per100m2: 0.333 };
    const v = validateConfig(cfg, deps);
    expect(v.ok).toBe(true);
    const r = api.resolve(cfg, hasher);
    for (const n of [r.widthMm, r.depthMm, r.areaMm2, r.centerRadiusMm, r.corridorWidthMm, r.tileColumns, r.tileRows, r.spatialCellMm, ...r.ringOffsetsMm, r.counts.trees.min]) {
      expect(Number.isSafeInteger(n)).toBe(true);
    }
    expect(r.widthMm).toBe(137123);
    expect(r.tileColumns).toBe(14);
    expect(r.counts.trees.min).toBe(Math.floor((333 * 137123 * 91500) / 1e11));
  });

  it("derives auto rings by rounding halves up and caps the spatial cell formula", () => {
    const at = (w: number) => api.resolve({ ...SHOWDOWN_60, size: { width: w, depth: 200 } }, hasher);
    expect(at(30).crossLinkRings).toBe(1);
    expect(at(90).crossLinkRings).toBe(2);
    expect(at(200).crossLinkRings).toBe(3);
    expect(at(200).spatialCellMm).toBe(2000);
  });
});
