import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { ArenaConfig } from "../../ports/arena-config.js";
import { DEFAULT_WALL_SHAPE_IDS, LARGE_100, SHOWDOWN_60, SMALL_40, createNobleHasher, resolve } from "../config/index.js";
import { createLayoutPrinter } from "../layout/index.js";
import { createAssetRegistry } from "../registry/registry.js";
import { runRules, type RuleContext } from "../schema/rule-registry.js";
import { boundaryRule } from "../schema/rules/boundary.js";
import { boundsRule } from "../schema/rules/bounds.js";
import { createCenterRule } from "../schema/rules/center-rule.js";
import { groundRule } from "../schema/rules/ground.js";
import { createNetworkRule } from "../schema/rules/network-rule.js";
import { coreRules1to5 } from "../schema/rules/rules-1-5.js";
import {
  configDepsFor,
  createDefaultZoneLayoutRegistry,
  createFoundationStages,
  createInitialState,
  createRng,
  prepareArena,
  runStages,
  toLayout,
  validateSeed,
  createWallShapeRegistry,
  type PipelineState,
} from "./index.js";

const hasher = createNobleHasher();
const registry = createAssetRegistry();
const zoneLayouts = createDefaultZoneLayoutRegistry();
const stages = createFoundationStages(zoneLayouts);
const printer = createLayoutPrinter();
const printLayout = printer.print.bind(printer);

function sized(width: number, depth: number): ArenaConfig {
  return { ...SHOWDOWN_60, id: `size-${width}x${depth}`, size: { width, depth } };
}

function build(config: ArenaConfig, seed = 1): PipelineState {
  const arena = resolve(config, hasher);
  return runStages(stages, createInitialState(config, arena, seed), createRng(seed));
}

function ctxOf(state: PipelineState): RuleContext {
  return { layout: toLayout(state), arena: state.arena, registry };
}

describe("zone layout center-arms-diamond", () => {
  it.each([30, 60, 100, 200])("builds centre, four arms and a diamond per ring at %i m", (side) => {
    const state = build(sized(side, side));
    const { arena } = state;
    const zl = state.zoneLayout;
    expect(zl).toBeDefined();
    if (zl === undefined) return;

    const center = zl.zones.find((z) => z.name === "center");
    expect(center?.shape).toEqual({ type: "circle", cx: 0, cz: 0, r: arena.centerRadiusMm });

    expect(zl.pathways.map((p) => p.side).sort()).toEqual(["east", "north", "south", "west"]);
    for (const p of zl.pathways) {
      expect(p.width).toBe(arena.corridorWidthMm);
      const end = p.points[p.points.length - 1];
      if (p.side === "north") expect(end).toEqual({ x: 0, z: -arena.halfDepthMm });
      if (p.side === "south") expect(end).toEqual({ x: 0, z: arena.halfDepthMm });
      if (p.side === "east") expect(end).toEqual({ x: arena.halfWidthMm, z: 0 });
      if (p.side === "west") expect(end).toEqual({ x: -arena.halfWidthMm, z: 0 });
    }

    expect(zl.crossLinks).toHaveLength(4 * arena.crossLinkRings);
    arena.ringOffsetsMm.forEach((d, i) => {
      const ring = zl.crossLinks.filter((c) => c.id.startsWith(`cross-link-r${i + 1}-`));
      expect(ring).toHaveLength(4);
      const pts = ring.flatMap((c) => c.points);
      for (const pt of pts) expect(Math.abs(pt.x) + Math.abs(pt.z)).toBe(d);
      for (const c of ring) expect(c.width).toBe(arena.corridorWidthMm);
    });

    // One keep-clear zone per pathway and cross-link, plus the centre.
    expect(zl.zones).toHaveLength(1 + zl.pathways.length + zl.crossLinks.length);
  });

  it("passes the network and centre rules on the empty arena", () => {
    for (const side of [30, 60, 100, 200]) {
      const ctx = ctxOf(build(sized(side, side)));
      expect(createNetworkRule().check(ctx)).toEqual([]);
      expect(createCenterRule().check(ctx)).toEqual([]);
    }
  });

  it("supports non-square arenas and honours explicit radius, width and rings", () => {
    const config: ArenaConfig = {
      ...sized(80, 50),
      centerZone: { radius: 10 },
      corridors: { width: 6, crossLinkRings: 2, zoneLayout: "center-arms-diamond" },
    };
    const state = build(config);
    expect(state.zoneLayout?.crossLinks).toHaveLength(8);
    expect(state.zoneLayout?.pathways.every((p) => p.width === 6000)).toBe(true);
    expect(createNetworkRule().check(ctxOf(state))).toEqual([]);
  });
});

describe("ground and boundary stages", () => {
  it("make 6 x 6 tiles of 10 m and four boundary boxes for the default", () => {
    const state = build(SHOWDOWN_60);
    const ground = state.placements.filter((p) => p.kind === "ground");
    const boundary = state.placements.filter((p) => p.kind === "boundary");
    expect(ground).toHaveLength(36);
    expect(boundary.map((p) => p.id)).toEqual(["boundary-north", "boundary-south", "boundary-west", "boundary-east"]);
    expect(ground.every((p) => p.footprint?.type === "rect")).toBe(true);
    expect(state.header?.config).toEqual({ id: "showdown-60", hash: state.arena.configHash });
    expect(state.header?.seed).toBe(1);
  });

  it("trim the last row and column when the tile does not divide the side", () => {
    const state = build({ ...sized(50, 35), ground: { ...SHOWDOWN_60.ground, tileSize: 12 } });
    expect(state.arena.tileColumns).toBe(5);
    expect(state.arena.tileRows).toBe(3);
    expect(state.placements.filter((p) => p.kind === "ground")).toHaveLength(15);
  });

  it("pass rules 1 to 5 for 30, 60, 100 and 200 m and other sizes", () => {
    const configs = [30, 60, 100, 200].map((s) => sized(s, s)).concat([sized(45, 70), sized(200, 30)]);
    for (const config of configs) {
      const ctx = ctxOf(build(config));
      expect(groundRule.check(ctx)).toEqual([]);
      expect(boundaryRule.check(ctx)).toEqual([]);
      expect(boundsRule.check(ctx)).toEqual([]);
      expect(runRules(coreRules1to5, ctx)).toEqual([]);
    }
  });

  it("detect a missing ground tile and a missing boundary side", () => {
    const state = build(SHOWDOWN_60);
    const layout = toLayout(state);
    const noTile = { ...layout, placements: layout.placements.filter((p) => p.id !== "ground-00-00") };
    expect(groundRule.check({ ...ctxOf(state), layout: noTile }).map((e) => e.code)).toContain("ground-gap");
    const noSide = { ...layout, placements: layout.placements.filter((p) => p.id !== "boundary-east") };
    expect(boundaryRule.check({ ...ctxOf(state), layout: noSide }).map((e) => e.code)).toContain("boundary-side-missing");
  });
});

describe("determinism", () => {
  it("gives identical bytes for the same seed and config", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4294967295 }), fc.constantFrom(SHOWDOWN_60, sized(40, 90)), (seed, config) => {
        const a = printLayout(toLayout(build(config, seed)));
        const b = printLayout(toLayout(build(config, seed)));
        expect(a).toBe(b);
      }),
      { numRuns: 100 },
    );
  });

  it("changes the header when the config changes", () => {
    const a = toLayout(build(SHOWDOWN_60));
    const b = toLayout(build({ ...SHOWDOWN_60, id: "other-60" }));
    expect(a.header.config.hash).not.toBe(b.header.config.hash);
  });

  it("does not mutate the input state", () => {
    const arena = resolve(SHOWDOWN_60, hasher);
    const initial = createInitialState(SHOWDOWN_60, arena, 5);
    runStages(stages, initial, createRng(5));
    expect(initial.placements).toEqual([]);
    expect(initial.header).toBeUndefined();
  });
});

describe("seed and rng", () => {
  it("accepts integers from 0 to 4294967295 and rejects the rest", () => {
    for (const ok of [0, 1, 4294967295]) expect(validateSeed(ok).ok).toBe(true);
    for (const bad of [-1, 4294967296, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "1", null, undefined]) {
      const r = validateSeed(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors[0]?.code).toBe("invalid-seed");
    }
  });

  it("repeats for the same seed and attempt and differs between attempts", () => {
    const draw = (seed: number, attempt: number): number[] => {
      const rng = createRng(seed, attempt);
      return Array.from({ length: 8 }, () => rng.int(0, 1_000_000));
    };
    expect(draw(7, 0)).toEqual(draw(7, 0));
    expect(draw(7, 2)).toEqual(draw(7, 2));
    expect(draw(7, 0)).not.toEqual(draw(7, 1));
    expect(draw(7, 1)).not.toEqual(draw(7, 2));
    expect(draw(7, 0)).not.toEqual(draw(8, 0));
  });

  it("keeps int within bounds and shuffles without losing items", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 4294967295 }), fc.integer({ min: 0, max: 3 }), (seed, attempt) => {
        const rng = createRng(seed, attempt);
        const v = rng.int(-5, 5);
        expect(v).toBeGreaterThanOrEqual(-5);
        expect(v).toBeLessThanOrEqual(5);
        expect(rng.shuffle([1, 2, 3, 4, 5]).sort()).toEqual([1, 2, 3, 4, 5]);
      }),
    );
    expect(() => createRng(1).pick([])).toThrow(RangeError);
    expect(() => createRng(1, -1)).toThrow(RangeError);
  });
});

describe("config preparation", () => {
  // The wall shape strategies arrive in task 8.2, so the shape id set is the default list here.
  const deps = {
    ...configDepsFor(registry, createWallShapeRegistry([]), zoneLayouts),
    wallShapes: new Set(DEFAULT_WALL_SHAPE_IDS),
  };

  it("uses showdown-60 when no config is given", () => {
    const r = prepareArena(undefined, deps, hasher);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.config.id).toBe("showdown-60");
  });

  it("accepts the other presets", () => {
    for (const preset of [SMALL_40, LARGE_100]) {
      const r = prepareArena(preset, { ...deps, wallShapes: new Set(preset.counts.wallShapes) }, hasher);
      expect(r.ok).toBe(true);
    }
  });

  it("returns the complete error list and builds nothing for an invalid config", () => {
    const bad = {
      ...SHOWDOWN_60,
      size: { width: 10, depth: 500 },
      boundary: { height: 9, thickness: 1 },
      corridors: { ...SHOWDOWN_60.corridors, zoneLayout: "nope" },
    } as ArenaConfig;
    const r = prepareArena(bad, deps, hasher);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const codes = r.errors.map((e) => e.code);
      expect(codes).toContain("size-out-of-range");
      expect(codes).toContain("boundary-out-of-range");
      expect(codes).toContain("unknown-zone-layout");
      expect(r.errors.length).toBeGreaterThanOrEqual(4);
    }
  });

  it("rejects odd-millimetre geometry that footprints cannot hold", () => {
    const r = prepareArena({ ...SHOWDOWN_60, size: { width: 60.001, depth: 60 } }, deps, hasher);
    expect(r.ok).toBe(false);
  });
});
