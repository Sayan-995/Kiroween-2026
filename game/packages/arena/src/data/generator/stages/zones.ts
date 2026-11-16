import type { ZoneLayoutRegistry } from "../registries/index.js";
import type { Stage } from "../pipeline.js";

/** Run the zone layout strategy that the config names and store its result in the state. */
export function createZonesStage(zoneLayouts: ZoneLayoutRegistry): Stage {
  return (state) => {
    const id = state.config.corridors.zoneLayout;
    const strategy = zoneLayouts.get(id);
    if (strategy === undefined) throw new Error(`zone layout "${id}" is not registered`);
    return { ...state, zoneLayout: strategy.build(state.arena) };
  };
}
