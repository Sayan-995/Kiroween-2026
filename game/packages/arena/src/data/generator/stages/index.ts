import type { ZoneLayoutRegistry } from "../registries/index.js";
import type { Stage } from "../pipeline.js";
import { boundaryStage } from "./boundary.js";
import { groundStage } from "./ground.js";
import { headerStage } from "./header.js";
import { createZonesStage } from "./zones.js";

export { boundaryStage, createZonesStage, groundStage, headerStage };
export {
  BUSH_ANCHOR_LIMIT_MM,
  BUSH_CLEARANCE_MM,
  BUSH_CLUSTER_MAX_BUSHES,
  BUSH_CLUSTER_MIN_BUSHES,
  BUSH_SPACING_MM,
  BUSH_SPREAD_MM,
  HIDING_RADIUS_MM,
  bushStage,
} from "./bushes.js";
export {
  COVER_CLEARANCE_MM,
  COVER_GROUP_MAX_ITEMS,
  COVER_GROUP_MIN_ITEMS,
  COVER_GROUP_RADIUS_MM,
  COVER_GROUP_SEPARATION_MM,
  createCoverStage,
  type CoverStageOptions,
} from "./cover.js";
export {
  NATURE_BETWEEN_REACH_MM,
  NATURE_BETWEEN_TREES,
  NATURE_BLOCKING_CLEARANCE_MM,
  NATURE_OUTER_RING_TREES,
  NATURE_ZONE_CLEARANCE_MM,
  PLANT_CLEARANCE_MM,
  createNatureStage,
  type NatureStageOptions,
} from "./nature.js";
export {
  WALL_FORMATION_CLEARANCE_MM,
  WALL_SEGMENT_HEIGHT_MM,
  WALL_TRIES_PER_SHAPE,
  WALL_ZONE_CLEARANCE_MM,
  createWallStage,
  type WallStageOptions,
} from "./walls.js";

/** The foundation stages in order: zones, ground, boundary, header. Later stages are appended after. */
export function createFoundationStages(zoneLayouts: ZoneLayoutRegistry): readonly Stage[] {
  return [createZonesStage(zoneLayouts), groundStage, boundaryStage, headerStage];
}
