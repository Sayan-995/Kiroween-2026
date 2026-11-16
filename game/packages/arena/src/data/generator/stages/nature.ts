import { shapeOps, type CircleShape, type Shape } from "../../geometry/index.js";
import type { Placement, PointMm } from "../../layout/types.js";
import type { AssetRegistry } from "../../registry/types.js";
import type { PipelineState, Stage } from "../pipeline.js";
import type { Rng } from "../rng.js";
import { createObstacleIndex, type ObstacleIndex } from "./obstacles.js";

/** Trees that must stand in the outer ring, and trees that must stand near two formations. */
export const NATURE_OUTER_RING_TREES = 6;
export const NATURE_BETWEEN_TREES = 4;
/** Outer ring threshold the stage aims for, a little above the 67 percent the nature rule checks. */
export const NATURE_OUTER_RING_PERCENT = 68;
/** Reach to a formation for a tree to count as standing between formations (the rule allows 8000). */
export const NATURE_BETWEEN_REACH_MM = 7900;
/** Free space kept between trees or rocks and the zones (corridors and centre). */
export const NATURE_ZONE_CLEARANCE_MM = 100;
/** Smallest free space kept between trunks or rocks and any other blocking footprint or the arena edge. */
export const NATURE_BLOCKING_CLEARANCE_MM = 1100;
export const NATURE_BUSH_CLEARANCE_MM = 300;
/** Free space between two neighbours of a chain: never touching, never wider than the agent inflation closes. */
export const NATURE_CHAIN_MIN_GAP_MM = 100;
export const NATURE_CHAIN_MAX_GAP_MM = 400;
/** Largest number of items that stand together in one grove. */
export const NATURE_GROVE_MAX = 4;

/**
 * Gap kept around trunks and rocks so the reachability grid sees an open lane, not a pinched pocket:
 * each side of the gap loses up to one touched cell plus the agent inflation (whole cells), and the
 * lane keeps two more cells. With the default 250 mm cell and 500 mm agent radius this is 2000 mm.
 */
export function natureGapMm(arena: { readonly reachabilityCellMm: number; readonly agentRadiusMm: number }): number {
  const cell = arena.reachabilityCellMm;
  const inflation = Math.ceil(arena.agentRadiusMm / cell) * cell;
  return Math.max(NATURE_BLOCKING_CLEARANCE_MM, 2 * (cell + inflation) + 2 * cell);
}
export const NATURE_TRIES_PER_ITEM = 2000;
/** Plants have no footprint. They only keep off corridors, the centre and blocking footprints. */
export const PLANT_CLEARANCE_MM = 300;
export const PLANT_EDGE_MARGIN_MM = 500;
export const PLANT_TRIES_PER_ITEM = 200;

export interface NatureStageOptions {
  readonly registry: AssetRegistry;
}

type TreeMode = "outer" | "between" | "any";

const pad = (n: number): string => String(n).padStart(4, "0");
const pointShape = (p: PointMm): CircleShape => ({ type: "circle", cx: p.x, cz: p.z, r: 0 });

/** Model for item `i`: the shuffled theme list in turn, so every model is used once the count allows. */
function cycle(models: readonly string[], rng: Rng): (i: number) => string {
  const order = rng.shuffle(models);
  return (i) => order[i % order.length] as string;
}

/**
 * Placement scale in thousandths: the registry default scale with its jitter applied, drawn as a whole
 * number of thousandths so the scale has at most three fractional digits.
 */
function drawScaleMilli(registry: AssetRegistry, asset: string, rng: Rng): number {
  const entry = registry.get(asset);
  if (entry === undefined) throw new Error(`nature model "${asset}" is not in the registry`);
  const base = Math.round(entry.defaultScale * 1000);
  const jitter = Math.round(entry.scaleJitter * 1000);
  const factor = 1000 + (jitter > 0 ? rng.int(-jitter, jitter) : 0);
  return Math.max(1, Math.floor((base * factor + 500) / 1000));
}

/** Circle footprint of a trunk or rock: the registry hint (measured at scale 1) times the scale. */
function circleFor(registry: AssetRegistry, asset: string, at: PointMm, scaleMilli: number): CircleShape {
  const hint = registry.get(asset)?.footprintHint;
  if (hint === undefined || hint.type !== "circle") throw new Error(`nature model "${asset}" needs a circle footprint hint`);
  return { type: "circle", cx: at.x, cz: at.z, r: Math.max(1, Math.floor((hint.rMm * scaleMilli + 500) / 1000)) };
}

/**
 * Tree, rock and plant stage. Draws the configured counts. Trees and rocks get circle footprints from
 * the registry hint, stay clear of the zones (so corridors and the centre stay open), of the blocking
 * footprints (with room for an agent to pass) and of the bushes, and never overlap each other. Of the
 * trees, six stand in the outer ring and four within reach of two different wall formations; the rest
 * are free. Plants have no footprint, keep off corridors, the centre and blocking footprints, and use
 * at least four theme models when the count allows.
 *
 * Throws when an item does not fit, so the generator retries with another random stream.
 */
export function createNatureStage(options: NatureStageOptions): Stage {
  const { registry } = options;
  return (state: PipelineState, rng: Rng): PipelineState => {
    const { arena, config } = state;
    if (state.zoneLayout === undefined) throw new Error("nature stage needs the zone layout; run the zones stage first");
    const { tree: treeModels, rock: rockModels, plant: plantModels } = config.theme;
    if (treeModels.length === 0 || rockModels.length === 0 || plantModels.length === 0) {
      throw new Error("theme needs tree, rock and plant models");
    }

    const trees = rng.int(arena.counts.trees.min, arena.counts.trees.max);
    const rocks = rng.int(arena.counts.rocks.min, arena.counts.rocks.max);
    const plants = rng.int(arena.counts.plants.min, arena.counts.plants.max);
    if (trees < NATURE_OUTER_RING_TREES + NATURE_BETWEEN_TREES) {
      throw new Error(`${trees} trees cannot cover ${NATURE_OUTER_RING_TREES} outer ring and ${NATURE_BETWEEN_TREES} in-between trees`);
    }

    const formations = new Map<string, Shape[]>();
    const wallPlacements: Placement[] = [];
    for (const p of state.placements) {
      if (p.kind !== "wall" || p.group === undefined || p.footprint === undefined) continue;
      wallPlacements.push(p);
      const list = formations.get(p.group) ?? [];
      list.push(p.footprint);
      formations.set(p.group, list);
    }
    if (formations.size < 2) throw new Error("trees between formations need at least two wall formations");

    const gap = natureGapMm(arena);
    const index: ObstacleIndex = createObstacleIndex(state, {
      zoneClearanceMm: NATURE_ZONE_CLEARANCE_MM,
      blockingClearanceMm: gap,
    });
    for (const p of state.placements) {
      if (p.kind === "bush") index.add(p.id, pointShape({ x: p.position.x, z: p.position.z }), NATURE_BUSH_CLEARANCE_MM);
    }

    const limits = {
      minX: -arena.halfWidthMm + gap,
      maxX: arena.halfWidthMm - gap,
      minZ: -arena.halfDepthMm + gap,
      maxZ: arena.halfDepthMm - gap,
    };
    const insideArena = (shape: Shape): boolean => {
      const b = shapeOps.bounds(shape);
      return b.minX >= limits.minX && b.maxX <= limits.maxX && b.minZ >= limits.minZ && b.maxZ <= limits.maxZ;
    };
    const anywhere = (): PointMm => ({ x: rng.int(limits.minX, limits.maxX), z: rng.int(limits.minZ, limits.maxZ) });

    const outerPoint = (): PointMm => {
      const p = anywhere();
      // The ring threshold in whole millimetres: |x| * 100 >= percent * halfWidth.
      const ringX = Math.ceil((NATURE_OUTER_RING_PERCENT * arena.halfWidthMm) / 100);
      const ringZ = Math.ceil((NATURE_OUTER_RING_PERCENT * arena.halfDepthMm) / 100);
      if (ringX > limits.maxX && ringZ > limits.maxZ) throw new Error("the outer ring has no room for trees");
      if (ringZ > limits.maxZ || (ringX <= limits.maxX && rng.chance(1, 2))) {
        const x = rng.int(ringX, limits.maxX);
        return { x: rng.chance(1, 2) ? x : -x, z: p.z };
      }
      const z = rng.int(ringZ, limits.maxZ);
      return { x: p.x, z: rng.chance(1, 2) ? z : -z };
    };

    // Only walls of a formation that has another formation within twice the reach can anchor such a tree.
    const anchors = wallPlacements.filter((w) => {
      for (const [group, parts] of formations) {
        if (group === w.group) continue;
        if (parts.some((part) => shapeOps.distance(w.footprint as Shape, part) <= 2 * NATURE_BETWEEN_REACH_MM)) return true;
      }
      return false;
    });
    if (anchors.length === 0) throw new Error(`no two wall formations are within ${2 * NATURE_BETWEEN_REACH_MM} mm of each other`);

    const betweenPoint = (): PointMm => {
      const wall = rng.pick(anchors);
      const reach = NATURE_BETWEEN_REACH_MM;
      return { x: wall.position.x + rng.int(-reach, reach), z: wall.position.z + rng.int(-reach, reach) };
    };

    const nearFormations = (shape: Shape): number => {
      let near = 0;
      for (const parts of formations.values()) {
        if (parts.some((part) => shapeOps.distance(shape, part) <= NATURE_BETWEEN_REACH_MM)) near += 1;
        if (near >= 2) break;
      }
      return near;
    };

    const inOuterRing = (p: PointMm): boolean =>
      Math.abs(p.x) * 100 >= NATURE_OUTER_RING_PERCENT * arena.halfWidthMm ||
      Math.abs(p.z) * 100 >= NATURE_OUTER_RING_PERCENT * arena.halfDepthMm;

    /*
     * Items of one run (same kind and mode) may stand together as a grove of up to NATURE_GROVE_MAX
     * items: a new item either keeps the full gap from everything, which starts a new grove, or stands
     * within `chainMax` of the item placed just before it (close enough that the reachability grid sees
     * the two as one obstacle), clear of the other grove members, and the full gap from everything
     * outside the grove. Grove members enter the obstacle index when the grove closes, so a lane
     * between a grove and any other obstacle is always at least the full gap wide.
     */
    const added: Placement[] = [];
    let grove: { readonly id: string; readonly shape: CircleShape }[] = [];
    const flush = (): void => {
      for (const member of grove) index.add(member.id, member.shape, gap);
      grove = [];
    };
    const cell = arena.reachabilityCellMm;
    const inflation = Math.ceil(arena.agentRadiusMm / cell) * cell;
    // A gap is closed when its midpoint is no further from either side than the inflation minus the
    // distance from a cell centre to its corner (rounded up to three quarters of a cell).
    const chainMax = Math.min(NATURE_CHAIN_MAX_GAP_MM, 2 * inflation - Math.ceil((3 * cell) / 2));
    const chainPoint = (prev: CircleShape, r: number): PointMm => {
      const reach = prev.r + r + chainMax;
      return { x: prev.cx + rng.int(-reach, reach), z: prev.cz + rng.int(-reach, reach) };
    };

    const place = (id: string, kind: "tree" | "rock", asset: string, mode: TreeMode): void => {
      const scaleMilli = drawScaleMilli(registry, asset, rng);
      const radius = circleFor(registry, asset, { x: 0, z: 0 }, scaleMilli).r;
      const last = grove[grove.length - 1];
      const canChain = last !== undefined && grove.length < NATURE_GROVE_MAX && chainMax >= NATURE_CHAIN_MIN_GAP_MM;
      for (let t = 0; t < NATURE_TRIES_PER_ITEM; t += 1) {
        const chained = canChain && t % 2 === 1;
        const at =
          chained && last !== undefined
            ? chainPoint(last.shape, radius)
            : mode === "outer"
              ? outerPoint()
              : mode === "between"
                ? betweenPoint()
                : anywhere();
        if (at.x < limits.minX || at.x > limits.maxX || at.z < limits.minZ || at.z > limits.maxZ) continue;
        const shape = circleFor(registry, asset, at, scaleMilli);
        if (!insideArena(shape) || index.blocked(shape)) continue;
        if (mode === "between" && nearFormations(shape) < 2) continue;
        if (mode === "outer" && !inOuterRing(at)) continue;
        const distances = grove.map((m) => shapeOps.distance(shape, m.shape));
        const standalone = distances.every((d) => d >= gap);
        const joins =
          canChain &&
          last !== undefined &&
          distances.every((d) => d >= NATURE_CHAIN_MIN_GAP_MM) &&
          shapeOps.distance(shape, last.shape) <= chainMax;
        if (!standalone && !joins) continue;
        if (standalone) flush();
        grove.push({ id, shape });
        added.push({
          id,
          kind,
          asset,
          position: { x: at.x, y: 0, z: at.z },
          yaw: rng.int(0, 359),
          scale: scaleMilli / 1000,
          footprint: shape,
        });
        return;
      }
      throw new Error(`${kind} "${id}" (${mode}) does not fit`);
    };

    const treeModel = cycle(treeModels, rng);
    // Trees between formations go first: the space near two formations is the scarcest.
    let run: TreeMode | undefined;
    for (let i = 0; i < trees; i += 1) {
      const mode: TreeMode = i < NATURE_BETWEEN_TREES ? "between" : i < NATURE_BETWEEN_TREES + NATURE_OUTER_RING_TREES ? "outer" : "any";
      if (mode !== run) flush();
      run = mode;
      place(`tree-${pad(i + 1)}`, "tree", treeModel(i), mode);
    }
    // Rocks continue the last grove of free trees, so a rock may stand beside a tree.
    const rockModel = cycle(rockModels, rng);
    for (let i = 0; i < rocks; i += 1) place(`rock-${pad(i + 1)}`, "rock", rockModel(i), "any");
    flush();

    const afterBlocking: PipelineState = { ...state, placements: [...state.placements, ...added] };
    const plantIndex = createObstacleIndex(afterBlocking, {
      zoneClearanceMm: PLANT_CLEARANCE_MM,
      blockingClearanceMm: PLANT_CLEARANCE_MM,
    });
    const plantModel = cycle(plantModels, rng);
    const plantLimits = {
      minX: -arena.halfWidthMm + PLANT_EDGE_MARGIN_MM,
      maxX: arena.halfWidthMm - PLANT_EDGE_MARGIN_MM,
      minZ: -arena.halfDepthMm + PLANT_EDGE_MARGIN_MM,
      maxZ: arena.halfDepthMm - PLANT_EDGE_MARGIN_MM,
    };
    for (let i = 0; i < plants; i += 1) {
      let at: PointMm | undefined;
      for (let t = 0; t < PLANT_TRIES_PER_ITEM && at === undefined; t += 1) {
        const p: PointMm = { x: rng.int(plantLimits.minX, plantLimits.maxX), z: rng.int(plantLimits.minZ, plantLimits.maxZ) };
        if (!plantIndex.blocked(pointShape(p))) at = p;
      }
      if (at === undefined) throw new Error(`plant ${i + 1} of ${plants} does not fit`);
      const asset = plantModel(i);
      added.push({
        id: `plant-${pad(i + 1)}`,
        kind: "plant",
        asset,
        position: { x: at.x, y: 0, z: at.z },
        yaw: rng.int(0, 359),
        scale: drawScaleMilli(registry, asset, rng) / 1000,
      });
    }

    return { ...state, placements: [...state.placements, ...added] };
  };
}
