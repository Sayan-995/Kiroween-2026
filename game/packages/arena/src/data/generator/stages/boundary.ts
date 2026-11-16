import type { Placement } from "../../layout/types.js";
import { withPlacements, type Stage } from "../pipeline.js";

interface Box {
  readonly name: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/**
 * Four boundary boxes outside the playable area. The north and south boxes run the full width plus
 * the thickness on both sides, so the corners are covered and the four footprints leave no gap.
 */
export const boundaryStage: Stage = (state) => {
  const { arena, config } = state;
  const t = arena.boundaryThicknessMm;
  const minX = -arena.halfWidthMm;
  const minZ = -arena.halfDepthMm;
  const maxX = minX + arena.widthMm;
  const maxZ = minZ + arena.depthMm;
  const boxes: readonly Box[] = [
    { name: "north", minX: minX - t, maxX: maxX + t, minZ: minZ - t, maxZ: minZ },
    { name: "south", minX: minX - t, maxX: maxX + t, minZ: maxZ, maxZ: maxZ + t },
    { name: "west", minX: minX - t, maxX: minX, minZ, maxZ },
    { name: "east", minX: maxX, maxX: maxX + t, minZ, maxZ },
  ];
  const placements: Placement[] = boxes.map((b) => {
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    return {
      id: `boundary-${b.name}`,
      kind: "boundary",
      asset: config.theme.boundary,
      position: { x: cx, y: 0, z: cz },
      yaw: 0,
      scale: 1,
      footprint: { type: "rect", cx, cz, halfW: (b.maxX - b.minX) / 2, halfD: (b.maxZ - b.minZ) / 2, yawDeg: 0 },
    };
  });
  return withPlacements(state, placements);
};
