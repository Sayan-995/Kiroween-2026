import { createZoneLayoutRegistry, type ZoneLayoutRegistry } from "../registries/index.js";
import { centerArmsDiamond } from "./center-arms-diamond.js";

export { CENTER_ARMS_DIAMOND_ID, centerArmsDiamond } from "./center-arms-diamond.js";

/** A new zone layout registry holding the built-in strategies. Each call builds its own registry. */
export function createDefaultZoneLayoutRegistry(): ZoneLayoutRegistry {
  return createZoneLayoutRegistry([centerArmsDiamond]);
}
