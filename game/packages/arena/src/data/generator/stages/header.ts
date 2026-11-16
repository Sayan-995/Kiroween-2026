import { buildHeader } from "../../layout/header.js";
import type { Stage } from "../pipeline.js";

/**
 * Write the Layout header with `buildHeader`: arena size, config id and hash, ground variation,
 * boundary, and the zones, pathways and cross-links of the zone layout. Needs the zones stage first.
 */
export const headerStage: Stage = (state) => {
  const { arena, config, zoneLayout } = state;
  if (zoneLayout === undefined) throw new Error("header stage needs the zones stage to run first");
  const header = buildHeader(
    arena,
    zoneLayout,
    { topHeight: arena.boundaryHeightMm, thickness: arena.boundaryThicknessMm },
    { enabled: config.ground.variation, tintRange: config.ground.tintRange },
  );
  return { ...state, header: { ...header, seed: state.seed } };
};
