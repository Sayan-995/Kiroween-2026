import { describe, expect, it } from "vitest";
import type { ArenaConfig } from "../../ports/arena-config.js";
import { DEFAULT_THEME, SHOWDOWN_60, createNobleHasher, resolve } from "../config/index.js";
import { shapeOps } from "../geometry/index.js";
import { createLayoutPrinter } from "../layout/index.js";
import { createAssetRegistry } from "../registry/registry.js";
import type { RuleContext } from "../schema/rule-registry.js";
import { createBushRule } from "../schema/rules/bush-rule.js";
import { createCenterRule } from "../schema/rules/center-rule.js";
import { createCoverRule } from "../schema/rules/cover-rule.js";
import { createNetworkRule } from "../schema/rules/network-rule.js";
import { createOverlapRule } from "../schema/rules/overlap-rule.js";
import {
  bushStage,
  createCoverStage,
  createDefaultWallShapeRegistry,
  createDefaultZoneLayoutRegistry,
  createFoundationStages,
  createInitialState,
  createRng,
  createWallStage,
  runStages,
  toLayout,
  type PipelineState,
  type Stage,
} from "./index.js";

const hasher = createNobleHasher();
const registry = createAssetRegistry();
const printer = createLayoutPrinter();

const stages: readonly Stage[] = Object.freeze([
  ...createFoundationStages(createDefaultZoneLayoutRegistry()),
  createWallStage({ wallShapes: createDefaultWallShapeRegistry(), registry }),
  bushStage,
  createCoverStage({ registry }),
]);

function sized(side: number): ArenaConfig {
  return {
    ...SHOWDOWN_60,
    id: `bush-cover-${side}`,
    size: { width: side, depth: side },
    counts: {
      ...SHOWDOWN_60.counts,
      wallFormations: { mode: "density", per100m2: 0.1 },
      bushClusters: { mode: "density", per100m2: 0.5 },
      barrels: { mode: "density", per100m2: 0.5 },
      crates: { mode: "density", per100m2: 0.5 },
      coverGroups: { mode: "density", per100m2: 0.2 },
    },
  };
}

/** Runs the stages the way the generator does: a failed attempt is retried with the next jumped stream. */
function build(config: ArenaConfig, seed = 1): PipelineState {
  const arena = resolve(config, hasher);
  let last: unknown;
  for (let attempt = 0; attempt < config.generation.maxAttempts; attempt += 1) {
    try {
      return runStages(stages, createInitialState(config, arena, seed), createRng(seed, attempt));
    } catch (error) {
      last = error;
    }
  }
  throw last;
}

const ctxOf = (state: PipelineState): RuleContext => ({ layout: toLayout(state), arena: state.arena, registry });
const bushRule = createBushRule({ theme: { bush: DEFAULT_THEME.bush } });
const coverRule = createCoverRule({ theme: { barrel: DEFAULT_THEME.barrel, crate: DEFAULT_THEME.crate } });

describe("bush and cover stages", () => {
  it.each([30, 60, 100, 200])("pass the bush, cover, overlap, centre and network rules at %i m", (side) => {
    for (const seed of [1, 2, 3]) {
      const state = build(sized(side), seed);
      const ctx = ctxOf(state);
      expect(bushRule.check(ctx)).toEqual([]);
      expect(coverRule.check(ctx)).toEqual([]);
      expect(createOverlapRule().check(ctx)).toEqual([]);
      expect(createCenterRule().check(ctx)).toEqual([]);
      expect(createNetworkRule().check(ctx)).toEqual([]);
    }
  });

  it("passes with the default showdown-60 preset", () => {
    const state = build(SHOWDOWN_60, 5);
    const ctx = ctxOf(state);
    expect(bushRule.check(ctx)).toEqual([]);
    expect(coverRule.check(ctx)).toEqual([]);
    expect(state.placements.filter((p) => p.kind === "bush" && p.group !== undefined).length).toBeGreaterThanOrEqual(40);
  });

  it("names clusters cluster-<n>, gives bushes no footprint and one compound hiding area each", () => {
    const state = build(SHOWDOWN_60, 4);
    const bushes = state.placements.filter((p) => p.kind === "bush");
    const clusters = new Set(bushes.map((b) => b.group));
    expect(state.arena.counts.bushClusters.min).toBeLessThanOrEqual(clusters.size);
    for (const b of bushes) {
      expect(b.group).toMatch(/^cluster-\d+$/);
      expect(b.zone).toBe("bush_cluster");
      expect(b.footprint).toBeUndefined();
    }
    expect(state.hidingAreas).toHaveLength(clusters.size);
    for (const area of state.hidingAreas) {
      expect(area.footprint.type).toBe("compound");
      for (const b of bushes.filter((x) => x.group === area.cluster)) {
        expect(shapeOps.contains(area.footprint, b.position.x, b.position.z)).toBe(true);
      }
    }
  });

  it("keeps bushes and cover out of the corridors", () => {
    const state = build(sized(60), 9);
    const corridors = (state.zoneLayout?.zones ?? []).filter((z) => z.name === "pathway");
    for (const p of state.placements.filter((q) => q.kind === "barrel" || q.kind === "crate")) {
      for (const z of corridors) expect(shapeOps.overlaps(p.footprint!, z.shape)).toBe(false);
    }
    for (const b of state.placements.filter((q) => q.kind === "bush")) {
      const point = { type: "circle", cx: b.position.x, cz: b.position.z, r: 0 } as const;
      for (const z of corridors) expect(shapeOps.overlaps(point, z.shape)).toBe(false);
    }
  });

  it("uses every enabled crate model and puts at most four items in the centre", () => {
    for (const side of [30, 60, 100, 200]) {
      const state = build(sized(side), 6);
      const crateAssets = new Set(state.placements.filter((p) => p.kind === "crate").map((p) => p.asset));
      expect([...crateAssets].sort()).toEqual([...DEFAULT_THEME.crate].sort());
      const centre = state.zoneLayout?.zones.find((z) => z.name === "center");
      const inCentre = state.placements.filter(
        (p) => (p.kind === "barrel" || p.kind === "crate") && shapeOps.overlaps(p.footprint!, centre!.shape),
      );
      expect(inCentre.length).toBeLessThanOrEqual(4);
    }
  });

  it("is deterministic and differs between seeds", () => {
    const print = (seed: number): string => printer.print(toLayout(build(SHOWDOWN_60, seed)));
    expect(print(11)).toBe(print(11));
    expect(print(11)).not.toBe(print(12));
  });
});
