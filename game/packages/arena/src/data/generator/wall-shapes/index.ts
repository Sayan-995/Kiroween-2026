import { createWallShapeRegistry, type WallShapeRegistry } from "../registries/index.js";
import { crossShape, lShape, ringOpeningShape, straightShape, uShape } from "./shapes.js";

export { CROSS_ID, L_ID, RING_OPENING_ID, STRAIGHT_ID, U_ID, crossShape, lShape, ringOpeningShape, straightShape, uShape } from "./shapes.js";
export { createPlanBuilder, type LocalPoint, type PlanBuilder, type RunDirection } from "./plan-builder.js";

/** A new wall shape registry holding the five built-in shapes. Each call builds its own registry. */
export function createDefaultWallShapeRegistry(): WallShapeRegistry {
  return createWallShapeRegistry([straightShape, lShape, uShape, crossShape, ringOpeningShape]);
}
