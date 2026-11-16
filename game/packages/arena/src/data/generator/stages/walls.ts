import { createSpatialIndex, type IndexedFootprint } from "../../footprint/spatial-index.js";
import { normalizeDeg, shapeOps, type Bounds, type RectShape } from "../../geometry/index.js";
import type { Placement } from "../../layout/types.js";
import type { AssetRegistry } from "../../registry/types.js";
import { withPlacements, type PipelineState, type Stage } from "../pipeline.js";
import type { WallShapeRegistry, WallShapeStrategy, WallSegmentPlan } from "../registries/index.js";
import type { Rng } from "../rng.js";

/** Wall segment height used when a shape plans its segments, from the design table (1.2 m). */
export const WALL_SEGMENT_HEIGHT_MM = 1200;
/** Free space kept between a wall and a pathway or the centre zone. */
export const WALL_ZONE_CLEARANCE_MM = 500;
/** Free space kept between two formations, and between a formation and the arena edge. */
export const WALL_FORMATION_CLEARANCE_MM = 1500;
/** Placement tries per shape before the stage moves on to the next shape. */
export const WALL_TRIES_PER_SHAPE = 800;
const MAX_SEGMENTS = 30;
const MIN_SEGMENTS = 2;
const YAWS: readonly number[] = [0, 90, 180, 270, 45, 135, 225, 315];

export interface WallStageOptions {
  readonly wallShapes: WallShapeRegistry;
  readonly registry: AssetRegistry;
}

interface SegmentType {
  readonly asset: string;
  readonly lengthMm: number;
}

interface Obstacle extends IndexedFootprint {
  readonly clearanceMm: number;
}

interface Candidate {
  readonly segments: readonly { readonly plan: WallSegmentPlan; readonly footprint: RectShape }[];
}

const pad = (n: number): string => String(n).padStart(2, "0");

/** Segment types of the theme with their length and the shared thickness, shortest first. */
function segmentTypes(state: PipelineState, registry: AssetRegistry): { types: readonly SegmentType[]; thicknessMm: number } {
  const types: SegmentType[] = [];
  let thicknessMm: number | undefined;
  for (const asset of state.config.theme.wallSegments) {
    const hint = registry.get(asset)?.footprintHint;
    if (hint === undefined || hint.type !== "rect") throw new Error(`wall segment "${asset}" has no rect footprint hint`);
    const length = 2 * hint.halfWMm;
    const thickness = 2 * hint.halfDMm;
    if (thicknessMm !== undefined && thickness !== thicknessMm) {
      throw new Error("theme wall segments must share one thickness");
    }
    thicknessMm = thickness;
    types.push({ asset, lengthMm: length });
  }
  if (types.length === 0 || thicknessMm === undefined) throw new Error("theme has no wall segments");
  types.sort((a, b) => a.lengthMm - b.lengthMm);
  return { types, thicknessMm };
}

function boundsOfPlans(plans: readonly WallSegmentPlan[]): Bounds {
  let box: Bounds | undefined;
  for (const plan of plans) {
    const b = shapeOps.bounds({
      type: "rect",
      cx: plan.centerMm.x,
      cz: plan.centerMm.z,
      halfW: plan.lengthMm / 2,
      halfD: plan.thicknessMm / 2,
      yawDeg: normalizeDeg(plan.yawDeg),
    });
    box =
      box === undefined
        ? b
        : {
            minX: Math.min(box.minX, b.minX),
            minZ: Math.min(box.minZ, b.minZ),
            maxX: Math.max(box.maxX, b.maxX),
            maxZ: Math.max(box.maxZ, b.maxZ),
          };
  }
  return box ?? { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
}

function rotate<T>(items: readonly T[], by: number): T[] {
  return items.map((_, i) => items[(i + by) % items.length] as T);
}

/**
 * Wall stage. Picks the formation count in `arena.counts.wallFormations`, uses every enabled shape
 * once before repeating one, and places each formation where all its segments keep clear of the
 * centre, the pathways, the arena edge and earlier formations. The first formations get the shapes
 * that no formation has used yet; when a shape does not fit, the next unused one is tried.
 *
 * Throws when fewer formations than the configured minimum fit, or when fewer than three distinct
 * shapes could be placed. The generator retries such an attempt with another random stream.
 */
export function createWallStage(options: WallStageOptions): Stage {
  return (state: PipelineState, rng: Rng): PipelineState => {
    const { arena, config } = state;
    if (state.zoneLayout === undefined) throw new Error("wall stage needs the zone layout; run the zones stage first");

    const strategies: WallShapeStrategy[] = [];
    for (const id of config.counts.wallShapes) {
      const strategy = options.wallShapes.get(id);
      if (strategy === undefined) throw new Error(`wall shape "${id}" is not registered`);
      if (!strategies.includes(strategy)) strategies.push(strategy);
    }
    if (strategies.length === 0) throw new Error("no wall shape is enabled");

    const { types, thicknessMm } = segmentTypes(state, options.registry);
    const lengths = types.map((t) => t.lengthMm);
    const assetOf = (lengthMm: number): string => {
      const found = types.find((t) => t.lengthMm === lengthMm);
      if (found === undefined) throw new Error(`no theme wall segment is ${lengthMm} mm long`);
      return found.asset;
    };

    const index = createSpatialIndex<Obstacle>({
      cellMm: arena.spatialCellMm,
      halfWidthMm: arena.halfWidthMm,
      halfDepthMm: arena.halfDepthMm,
    });
    for (const zone of state.zoneLayout.zones) {
      index.insert({ id: zone.id, shape: zone.shape, clearanceMm: WALL_ZONE_CLEARANCE_MM });
    }

    const edge = WALL_FORMATION_CLEARANCE_MM;
    const limits = {
      minX: -arena.halfWidthMm + edge,
      maxX: arena.halfWidthMm - edge,
      minZ: -arena.halfDepthMm + edge,
      maxZ: arena.halfDepthMm - edge,
    };
    const shorter = Math.min(arena.widthMm, arena.depthMm);
    const sizeCap = 6 + 2 * Math.floor(shorter / 10000);

    const fits = (candidate: Candidate): boolean => {
      for (const { footprint } of candidate.segments) {
        const box = shapeOps.bounds(footprint);
        if (box.minX < limits.minX || box.maxX > limits.maxX || box.minZ < limits.minZ || box.maxZ > limits.maxZ) {
          return false;
        }
        const reach = Math.max(WALL_ZONE_CLEARANCE_MM, WALL_FORMATION_CLEARANCE_MM);
        const region = { minX: box.minX - reach, maxX: box.maxX + reach, minZ: box.minZ - reach, maxZ: box.maxZ + reach };
        for (const other of index.candidatesInRegion(region)) {
          if (shapeOps.distance(footprint, other.shape) < other.clearanceMm) return false;
        }
      }
      return true;
    };

    const tryShape = (strategy: WallShapeStrategy): Candidate | undefined => {
      for (let attempt = 0; attempt < WALL_TRIES_PER_SHAPE; attempt += 1) {
        // The size limit shrinks to the shape minimum over the tries, so a crowded arena still gets small formations.
        const startCap = Math.max(strategy.minSegments, Math.min(strategy.maxSegments, sizeCap));
        const cap = startCap - Math.floor(((startCap - strategy.minSegments) * attempt) / (WALL_TRIES_PER_SHAPE - 1));
        const segmentCount = rng.int(strategy.minSegments, cap);
        const yawDeg = rng.pick(YAWS);
        // Build around the origin, then slide the whole formation to a random spot inside the arena limits.
        const atOrigin = strategy.build({
          arena,
          originMm: { x: 0, z: 0 },
          yawDeg,
          segmentCount,
          // Every other try starts with the shortest segment, which suits crowded arenas.
          segmentLengthsMm: rotate(lengths, rng.int(0, lengths.length - 1) * (attempt % 2)),
          thicknessMm,
          heightMm: WALL_SEGMENT_HEIGHT_MM,
        });
        if (atOrigin.length < MIN_SEGMENTS || atOrigin.length > MAX_SEGMENTS) continue;
        const extent = boundsOfPlans(atOrigin);
        const loX = Math.ceil((limits.minX - extent.minX) / 100);
        const hiX = Math.floor((limits.maxX - extent.maxX) / 100);
        const loZ = Math.ceil((limits.minZ - extent.minZ) / 100);
        const hiZ = Math.floor((limits.maxZ - extent.maxZ) / 100);
        if (loX > hiX || loZ > hiZ) continue;
        const dx = rng.int(loX, hiX) * 100;
        const dz = rng.int(loZ, hiZ) * 100;
        const plans = atOrigin.map((p) => ({ ...p, centerMm: { x: p.centerMm.x + dx, z: p.centerMm.z + dz } }));
        const candidate: Candidate = {
          segments: plans.map((plan) => ({
            plan,
            footprint: {
              type: "rect",
              cx: plan.centerMm.x,
              cz: plan.centerMm.z,
              halfW: plan.lengthMm / 2,
              halfD: plan.thicknessMm / 2,
              yawDeg: normalizeDeg(plan.yawDeg),
            },
          })),
        };
        if (fits(candidate)) return candidate;
      }
      return undefined;
    };

    const wanted = rng.int(arena.counts.wallFormations.min, arena.counts.wallFormations.max);
    const used = new Set<string>();
    const added: Placement[] = [];
    for (let n = 1; n <= wanted; n += 1) {
      const fresh = rng.shuffle(strategies.filter((s) => !used.has(s.id)));
      const repeat = rng.shuffle(strategies.filter((s) => used.has(s.id)));
      let placed = false;
      for (const strategy of [...fresh, ...repeat]) {
        const candidate = tryShape(strategy);
        if (candidate === undefined) continue;
        const group = `formation-${pad(n)}-${strategy.id}`;
        candidate.segments.forEach(({ plan, footprint }, i) => {
          const id = `wall-${pad(n)}-${pad(i + 1)}`;
          index.insert({ id, shape: footprint, clearanceMm: WALL_FORMATION_CLEARANCE_MM });
          added.push({
            id,
            kind: "wall",
            asset: assetOf(plan.lengthMm),
            position: { x: plan.centerMm.x, y: 0, z: plan.centerMm.z },
            yaw: footprint.yawDeg,
            scale: 1,
            group,
            zone: "wall_formation",
            footprint,
          });
        });
        used.add(strategy.id);
        placed = true;
        break;
      }
      if (!placed) break;
    }

    const formations = new Set(added.map((p) => p.group)).size;
    if (formations < arena.counts.wallFormations.min) {
      throw new Error(`only ${formations} wall formations fit, the configured minimum is ${arena.counts.wallFormations.min}`);
    }
    const needed = Math.min(3, strategies.length);
    if (used.size < needed) {
      throw new Error(`wall formations use ${used.size} distinct shapes, at least ${needed} are needed`);
    }
    return withPlacements(state, added);
  };
}
