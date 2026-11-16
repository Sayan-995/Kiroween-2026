import { describe, expect, it } from "vitest";
import type { ArenaConfig } from "../../ports/arena-config.js";
import { LARGE_100, SHOWDOWN_60, SMALL_40, createNobleHasher } from "../config/index.js";
import { createLayoutPrinter } from "../layout/index.js";
import { createAssetRegistry } from "../registry/registry.js";
import { createLayoutSchema } from "../schema/layout-schema.js";
import {
  createDefaultWallShapeRegistry,
  createDefaultZoneLayoutRegistry,
  createGenerator,
  type GenerationError,
  type LayoutValidator,
} from "./index.js";

const hasher = createNobleHasher();
const registry = createAssetRegistry();
const printer = createLayoutPrinter();
const layoutSchema = createLayoutSchema({ registry, hasher });
const generator = createGenerator({
  registry,
  hasher,
  layoutSchema,
  wallShapes: createDefaultWallShapeRegistry(),
  zoneLayouts: createDefaultZoneLayoutRegistry(),
});

/**
 * Density counts so every size gets counts that scale with its area: the `small-40` densities up to
 * 60 m on the longer side, the `large-100` densities above. Below 40 m on the shorter side the centre
 * (8 m radius at least), the arms and the cross-link diamond fill most of the arena: the few formations
 * the `small-40` density gives end up in separate corners, where no tree can stand within 8 m of two
 * of them, and the corners have room for only a few rocks. Those sizes get more formations and fewer
 * rocks.
 */
function sized(width: number, depth: number): ArenaConfig {
  const preset = Math.max(width, depth) <= 60 ? SMALL_40 : LARGE_100;
  const tight = Math.min(width, depth) < 40;
  return {
    ...preset,
    id: `generator-${width}x${depth}`,
    size: { width, depth },
    counts: {
      ...preset.counts,
      ...(tight ? { wallFormations: { mode: "absolute", min: 5, max: 7 }, rocks: { mode: "absolute", min: 2, max: 3 } } : {}),
    },
    triangleBudget: 5_000_000,
  };
}

describe("createGenerator", () => {
  it("generates Layouts that pass the whole rule chain for 20 seeds of the default preset", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const r = generator.generate(seed);
      expect(r.ok, `seed ${seed}: ${r.ok ? "" : JSON.stringify(r.errors)}`).toBe(true);
      if (r.ok) expect(layoutSchema.validate(r.value, SHOWDOWN_60)).toEqual([]);
    }
  }, 120_000);

  it.each([
    [30, 30],
    [100, 100],
    [200, 200],
    [40, 90],
    [150, 60],
  ])("generates valid Layouts at %i m by %i m", (width, depth) => {
    const config = sized(width, depth);
    // Two seeds at the largest size keep the run short; the property tests cover more.
    const seeds = width * depth >= 40_000 ? [1, 2] : [1, 2, 3];
    for (const seed of seeds) {
      const r = generator.generate(seed, config);
      expect(r.ok, `seed ${seed}: ${r.ok ? "" : JSON.stringify(r.errors)}`).toBe(true);
      if (r.ok) expect(layoutSchema.validate(r.value, config)).toEqual([]);
    }
  }, 300_000);

  it.each([
    ["small-40", SMALL_40],
    ["large-100", LARGE_100],
    ["60 m with density counts", sized(60, 60)],
  ])("generates valid Layouts for %s", (_name, config) => {
    for (const seed of [4, 5, 6]) {
      const r = generator.generate(seed, config);
      expect(r.ok, `seed ${seed}: ${r.ok ? "" : JSON.stringify(r.errors)}`).toBe(true);
      if (r.ok) expect(layoutSchema.validate(r.value, config)).toEqual([]);
    }
  }, 120_000);

  it("uses the theme models, circle footprints for trees and rocks and none for plants", () => {
    const r = generator.generate(7);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const of = (kind: string) => r.value.placements.filter((p) => p.kind === kind);
    expect(of("tree")).toHaveLength(SHOWDOWN_60.counts.trees.mode === "absolute" ? SHOWDOWN_60.counts.trees.max : 0);
    for (const p of [...of("tree"), ...of("rock")]) expect(p.footprint?.type).toBe("circle");
    for (const p of of("plant")) expect(p.footprint).toBeUndefined();
    expect(new Set(of("tree").map((p) => p.asset)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(of("rock").map((p) => p.asset)).size).toBeGreaterThanOrEqual(2);
    expect(new Set(of("plant").map((p) => p.asset)).size).toBeGreaterThanOrEqual(4);
  });

  it("is deterministic for the same seed and config, and differs between seeds", () => {
    const a = generator.generate(11);
    const b = generator.generate(11);
    const c = generator.generate(12);
    expect(a.ok && b.ok && c.ok).toBe(true);
    if (a.ok && b.ok && c.ok) {
      expect(printer.print(a.value)).toBe(printer.print(b.value));
      expect(printer.print(a.value)).not.toBe(printer.print(c.value));
    }
  });

  it("returns the complete config error list and generates nothing for an invalid config", () => {
    const bad = {
      ...SHOWDOWN_60,
      size: { width: 10, depth: 500 },
      boundary: { height: 9, thickness: 1 },
      corridors: { ...SHOWDOWN_60.corridors, zoneLayout: "nope" },
    } as ArenaConfig;
    let validated = 0;
    const counting: LayoutValidator = { validate: () => (validated += 1, []) };
    const g = createGenerator({
      registry,
      hasher,
      layoutSchema: counting,
      wallShapes: createDefaultWallShapeRegistry(),
      zoneLayouts: createDefaultZoneLayoutRegistry(),
    });
    const r = g.generate(1, bad);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const codes = r.errors.map((e) => e.code);
      expect(codes).toContain("size-out-of-range");
      expect(codes).toContain("boundary-out-of-range");
      expect(codes).toContain("unknown-zone-layout");
    }
    expect(validated).toBe(0);
  });

  it("rejects an invalid seed", () => {
    const r = generator.generate(-1);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]?.code).toBe("invalid-seed");
  });

  it("returns a GenerationError that names the budget when every attempt exceeds the Triangle_Budget", () => {
    const config: ArenaConfig = { ...SHOWDOWN_60, id: "tight-budget", triangleBudget: 10_000, generation: { maxAttempts: 3 } };
    const r = generator.generate(1, config);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors).toHaveLength(1);
      expect(r.errors[0]?.code).toBe("budget-exceeded");
      expect(r.errors[0]?.message).toContain("triangle-budget-exceeded");
    }
  });

  it("retries with a jumped stream and reports the last rule failure when an injected rule always fails", () => {
    const failing: LayoutValidator = {
      validate: () => [{ code: "always", path: "placements", message: "injected failure" }],
    };
    const g = createGenerator({
      registry,
      hasher,
      layoutSchema: failing,
      wallShapes: createDefaultWallShapeRegistry(),
      zoneLayouts: createDefaultZoneLayoutRegistry(),
    });
    const r = g.generate(1, { ...SHOWDOWN_60, generation: { maxAttempts: 2 } });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors[0]?.code).toBe("validation-failed");
      expect((r.errors[0] as GenerationError | undefined)?.attempt).toBe(1);
      expect(r.errors[0]?.message).toContain("injected failure");
    }
  });

  /*
   * Requirement 18 allows sizes with up to three fractional digits, so 60.001 m is a valid config.
   * Footprints and positions are whole millimetres, and the arena is centred on the origin with
   * halves floored, so an odd millimetre side would leave ground tiles and boundary boxes off by half
   * a millimetre. Making that exact needs half-millimetre footprints or an off-centre arena in the
   * geometry, ground, boundary and bounds rules. The generator instead refuses such sizes with a named
   * error and builds nothing. Sizes in whole even millimetres (every 0.002 m step) work.
   */
  it("refuses odd-millimetre sizes with a named error instead of an inexact Layout", () => {
    const r = generator.generate(1, { ...SHOWDOWN_60, size: { width: 60.001, depth: 60 } });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors[0]?.code).toBe("unrepresentable-geometry");
      expect(r.errors[0]?.message).toContain("width 60001 mm");
    }
  });

  it("accepts even-millimetre fractional sizes", () => {
    const config = { ...sized(40.002, 40.004), id: "fractional" };
    const r = generator.generate(1, config);
    expect(r.ok, r.ok ? "" : JSON.stringify(r.errors)).toBe(true);
  });
});
