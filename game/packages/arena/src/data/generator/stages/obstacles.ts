import { createSpatialIndex, type IndexedFootprint } from "../../footprint/spatial-index.js";
import { shapeOps, type Shape } from "../../geometry/index.js";
import type { PipelineState } from "../pipeline.js";

interface Obstacle extends IndexedFootprint {
  readonly clearanceMm: number;
}

/** Free-space test over zones, blocking placements and anything the stage adds later. */
export interface ObstacleIndex {
  /** Add a shape that later candidates must stay `clearanceMm` away from. */
  add(id: string, shape: Shape, clearanceMm: number): void;
  /** True when the shape overlaps, or comes closer than the clearance of, any added shape. */
  blocked(shape: Shape): boolean;
}

export interface ObstacleOptions {
  /** Clearance kept from every zone. */
  readonly zoneClearanceMm: number;
  /** Clearance kept from every placement that has a blocking footprint. */
  readonly blockingClearanceMm: number;
  /** Leave the centre zone out, for stages that may place low cover inside it. */
  readonly skipCenter?: boolean;
}

/** Spatial index of the zones and blocking footprints already in the state. */
export function createObstacleIndex(state: PipelineState, options: ObstacleOptions): ObstacleIndex {
  const { arena } = state;
  const index = createSpatialIndex<Obstacle>({
    cellMm: arena.spatialCellMm,
    halfWidthMm: arena.halfWidthMm,
    halfDepthMm: arena.halfDepthMm,
  });
  let reach = 1;
  const add = (id: string, shape: Shape, clearanceMm: number): void => {
    reach = Math.max(reach, clearanceMm);
    index.insert({ id, shape, clearanceMm });
  };
  for (const zone of state.zoneLayout?.zones ?? []) {
    if (options.skipCenter === true && zone.name === "center") continue;
    add(zone.id, zone.shape, options.zoneClearanceMm);
  }
  for (const p of state.placements) {
    if (p.footprint === undefined || p.kind === "ground" || p.kind === "boundary") continue;
    add(p.id, p.footprint, options.blockingClearanceMm);
  }
  return {
    add,
    blocked(shape: Shape): boolean {
      const box = shapeOps.bounds(shape);
      const region = { minX: box.minX - reach, maxX: box.maxX + reach, minZ: box.minZ - reach, maxZ: box.maxZ + reach };
      for (const other of index.candidatesInRegion(region)) {
        if (shapeOps.distance(shape, other.shape) < Math.max(other.clearanceMm, 1)) return true;
      }
      return false;
    },
  };
}
