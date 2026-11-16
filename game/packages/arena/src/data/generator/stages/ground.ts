import type { Placement } from "../../layout/types.js";
import { withPlacements, type Stage } from "../pipeline.js";

const pad = (n: number): string => String(n).padStart(2, "0");

/**
 * Ground tiles of the configured size on a grid anchored at the north-west corner, with the last row
 * and column trimmed to the arena edge. Each tile is an axis-aligned rect footprint.
 */
export const groundStage: Stage = (state) => {
  const { arena, config } = state;
  const minX = -arena.halfWidthMm;
  const minZ = -arena.halfDepthMm;
  const maxX = minX + arena.widthMm;
  const maxZ = minZ + arena.depthMm;
  const tile = arena.tileMm;
  const tiles: Placement[] = [];
  for (let row = 0; row < arena.tileRows; row += 1) {
    const z0 = minZ + row * tile;
    const z1 = Math.min(z0 + tile, maxZ);
    for (let col = 0; col < arena.tileColumns; col += 1) {
      const x0 = minX + col * tile;
      const x1 = Math.min(x0 + tile, maxX);
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      tiles.push({
        id: `ground-${pad(row)}-${pad(col)}`,
        kind: "ground",
        asset: config.theme.ground,
        position: { x: cx, y: 0, z: cz },
        yaw: 0,
        scale: 1,
        footprint: { type: "rect", cx, cz, halfW: (x1 - x0) / 2, halfD: (z1 - z0) / 2, yawDeg: 0 },
      });
    }
  }
  return withPlacements(state, tiles);
};
