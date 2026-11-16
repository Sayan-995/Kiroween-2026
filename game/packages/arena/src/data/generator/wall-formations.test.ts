import { describe, expect, it } from "vitest";
import type { ArenaConfig } from "../../ports/arena-config.js";
import { DEFAULT_WALL_SHAPE_IDS, SHOWDOWN_60, createNobleHasher, resolve } from "../config/index.js";
import { shapeOps } from "../geometry/index.js";
import { createLayoutPrinter } from "../layout/index.js";
import { createAssetRegistry } from "../registry/registry.js";
import type { RuleContext } from "../schema/rule-registry.js";
import { createCenterRule } from "../schema/rules/center-rule.js";
import { createNetworkRule } from "../schema/rules/network-rule.js";
import { createOverlapRule } from "../schema/rules/overlap-rule.js";
import { createWallRule } from "../schema/rules/wall-rule.js";
import {
  createDefaultWallShapeRegistry,
  createDefaultZoneLayoutRegistry,
  createFoundationStages,
  createInitialState,
  createRng,
  createWallStage,
  createWallShapeRegistry,
  runStages,
  toLayout,
  type PipelineState,
  type Stage,
} from "./index.js";

const hasher = createNobleHasher();
const registry = createAssetRegistry();
const wallShapes = createDefaultWallShapeRegistry();
const printer = createLayoutPrinter();

const stages: readonly Stage[] = Object.freeze([
  ...createFoundationStages(createDefaultZoneLayoutRegistry()),
  createWallStage({ wallShapes, registry }),
]);

function sized(side: number, shapes: readonly string[] = DEFAULT_WALL_SHAPE_IDS): ArenaConfig {
  return {
    ...SHOWDOWN_60,
    id: `walls-${side}`,
    size: { width: side, depth: side },
    counts: { ...SHOWDOWN_60.counts, wallFormations: { mode: "density", per100m2: 0.1 }, wallShapes: [...shapes] },
  };
}

function build(config: ArenaConfig, seed = 1): PipelineState {
  const arena = resolve(config, hasher);
  return runStages(stages, createInitialState(config, arena, seed), createRng(seed));
}

function ctxOf(state: PipelineState): RuleContext {
  return { layout: toLayout(state), arena: state.arena, registry };
}

const wallRule = (config: ArenaConfig) =>
  createWallRule({ theme: { wallSegments: config.theme.wallSegments }, enabledShapes: config.counts.wallShapes });

const walls = (state: PipelineState) => state.placements.filter((p) => p.kind === "wall");
const shapeOfGroup = (group: string | undefined): string | undefined => /^formation-\d+-(.+)$/.exec(group ?? "")?.[1];

describe("default wall shape registry", () => {
  it("holds exactly the ids in DEFAULT_WALL_SHAPE_IDS", () => {
    expect([...wallShapes.ids()].sort()).toEqual([...DEFAULT_WALL_SHAPE_IDS].sort());
  });

  it("builds a separate registry on every call", () => {
    expect(createDefaultWallShapeRegistry()).not.toBe(wallShapes);
  });
});

describe("wall stage", () => {
  it.each([30, 60, 100, 200])("passes the wall, overlap, centre and network rules at %i m", (side) => {
    const config = sized(side);
    for (const seed of [1, 2, 3]) {
      const state = build(config, seed);
      const ctx = ctxOf(state);
      expect(wallRule(config).check(ctx)).toEqual([]);
      expect(createOverlapRule().check(ctx)).toEqual([]);
      expect(createCenterRule().check(ctx)).toEqual([]);
      expect(createNetworkRule().check(ctx)).toEqual([]);
    }
  });

  it.each([
    ["straight", 30],
    ["straight", 60],
    ["straight", 100],
    ["straight", 200],
    ["L", 30],
    ["L", 60],
    ["L", 100],
    ["L", 200],
    ["U", 30],
    ["U", 60],
    ["U", 100],
    ["U", 200],
    ["cross", 30],
    ["cross", 60],
    ["cross", 100],
    ["cross", 200],
    ["ring-opening", 30],
    ["ring-opening", 60],
    ["ring-opening", 100],
    ["ring-opening", 200],
  ] as const)("places shape %s at %i m without overlaps", (shape, side) => {
    const config = sized(side, [shape]);
    const state = build(config);
    const groups = new Set(walls(state).map((p) => p.group));
    expect(groups.size).toBeGreaterThanOrEqual(state.arena.counts.wallFormations.min);
    expect([...groups].every((g) => shapeOfGroup(g) === shape)).toBe(true);
    const errors = [...wallRule(config).check(ctxOf(state)), ...createOverlapRule().check(ctxOf(state))];
    // A single enabled shape cannot give three distinct shapes, every other rule must pass.
    expect(errors.filter((e) => e.code !== "wall-shape-variety")).toEqual([]);
  });

  it("uses every enabled shape before repeating one, with at least three distinct", () => {
    for (const side of [30, 60, 100, 200]) {
      const state = build(sized(side), 7);
      const order = [...new Set(walls(state).map((p) => p.group))].sort().map(shapeOfGroup);
      expect(new Set(order).size).toBeGreaterThanOrEqual(3);
      expect(new Set(order.slice(0, 5)).size).toBe(Math.min(5, order.length));
    }
  });

  it("reads only the enabled shapes from the registry", () => {
    const state = build(sized(100, ["straight", "L", "U"]));
    const shapes = new Set(walls(state).map((p) => shapeOfGroup(p.group)));
    expect([...shapes].sort()).toEqual(["L", "U", "straight"]);
  });

  it("fails clearly for an enabled shape the registry does not hold", () => {
    const stage = createWallStage({ wallShapes: createWallShapeRegistry([]), registry });
    const config = sized(60);
    const arena = resolve(config, hasher);
    const initial = runStages(createFoundationStages(createDefaultZoneLayoutRegistry()), createInitialState(config, arena, 1), createRng(1));
    expect(() => stage(initial, createRng(1))).toThrow(/not registered/);
  });

  it("emits blocking footprints that match the segment mesh bounds, in the wall_formation zone", () => {
    const state = build(SHOWDOWN_60, 4);
    const placed = walls(state);
    expect(placed.length).toBeGreaterThan(0);
    for (const p of placed) {
      const hint = registry.get(p.asset)?.footprintHint;
      expect(hint?.type).toBe("rect");
      expect(p.zone).toBe("wall_formation");
      expect(p.group).toMatch(/^formation-\d+-/);
      expect(p.footprint?.type).toBe("rect");
      if (p.footprint?.type === "rect" && hint?.type === "rect") {
        expect(p.footprint.halfW).toBe(hint.halfWMm);
        expect(p.footprint.halfD).toBe(hint.halfDMm);
      }
    }
  });

  it("keeps every segment out of the centre and the pathways", () => {
    const state = build(sized(60), 9);
    for (const p of walls(state)) {
      for (const zone of state.zoneLayout?.zones ?? []) {
        expect(shapeOps.overlaps(p.footprint!, zone.shape)).toBe(false);
      }
    }
  });

  it("keeps formations at least the clearance apart", () => {
    const state = build(sized(100), 5);
    const placed = walls(state);
    for (const a of placed) {
      for (const b of placed) {
        if (a.group === b.group) continue;
        expect(shapeOps.distance(a.footprint!, b.footprint!)).toBeGreaterThanOrEqual(1500);
      }
    }
  });

  it("is deterministic and differs between seeds", () => {
    const print = (seed: number): string => printer.print(toLayout(build(SHOWDOWN_60, seed)));
    expect(print(11)).toBe(print(11));
    expect(print(11)).not.toBe(print(12));
  });
});
