import { DEFAULT_ZONE_LAYOUT_ID } from "../../config/index.js";
import { isqrt, type RectShape } from "../../geometry/index.js";
import type { PathDef, PointMm, Side, ZoneDef } from "../../layout/types.js";
import type { ResolvedArena, ZoneLayoutResult, ZoneLayoutStrategy } from "../registries/index.js";

export const CENTER_ARMS_DIAMOND_ID: string = DEFAULT_ZONE_LAYOUT_ID;

interface Arm {
  readonly side: Side;
  /** Unit direction on the ground plane (north is -Z, east is +X). */
  readonly dx: -1 | 0 | 1;
  readonly dz: -1 | 0 | 1;
}

const ARMS: readonly Arm[] = [
  { side: "north", dx: 0, dz: -1 },
  { side: "east", dx: 1, dz: 0 },
  { side: "south", dx: 0, dz: 1 },
  { side: "west", dx: -1, dz: 0 },
];

/** Diamond edges in walk order: each joins two neighbouring arms. `yawDeg` follows the edge direction. */
const LINKS: readonly { readonly name: string; readonly from: number; readonly to: number; readonly yawDeg: number }[] = [
  { name: "ne", from: 0, to: 1, yawDeg: 45 },
  { name: "es", from: 1, to: 2, yawDeg: 135 },
  { name: "sw", from: 2, to: 3, yawDeg: 45 },
  { name: "wn", from: 3, to: 0, yawDeg: 135 },
];

const half = (n: number): number => Math.floor(n / 2);

/** Rect zone along an axis-aligned arm between two distances from the origin. */
function armZone(arm: Arm, fromMm: number, toMm: number, widthMm: number): RectShape {
  const length = toMm - fromMm;
  const mid = fromMm + half(length);
  const alongX = arm.dx !== 0;
  return {
    type: "rect",
    cx: arm.dx * mid,
    cz: arm.dz * mid,
    halfW: alongX ? half(length) : half(widthMm),
    halfD: alongX ? half(widthMm) : half(length),
    yawDeg: 0,
  };
}

/** Distance from the origin to the arena edge along an arm. */
function reachOf(arm: Arm, arena: ResolvedArena): number {
  return arm.dx !== 0 ? arena.halfWidthMm : arena.halfDepthMm;
}

function armPoint(arm: Arm, distanceMm: number): PointMm {
  return { x: arm.dx * distanceMm, z: arm.dz * distanceMm };
}

/**
 * `center-arms-diamond`: a circle zone on the origin with the configured radius, four straight pathway
 * arms from the circle to the north, east, south and west edges, and for each configured ring four
 * cross-links joining the arms at the ring offset (a diamond). Every pathway and cross-link zone is a
 * keep-clear corridor of the configured width.
 */
export const centerArmsDiamond: ZoneLayoutStrategy = {
  id: CENTER_ARMS_DIAMOND_ID,
  build(arena: ResolvedArena): ZoneLayoutResult {
    const { centerRadiusMm: r, corridorWidthMm: w } = arena;
    const zones: ZoneDef[] = [
      { name: "center", id: "center", shape: { type: "circle", cx: 0, cz: 0, r } },
    ];
    const pathways: PathDef[] = [];
    const crossLinks: PathDef[] = [];

    for (const arm of ARMS) {
      const reach = reachOf(arm, arena);
      pathways.push({
        id: `pathway-${arm.side}`,
        points: [armPoint(arm, r), armPoint(arm, reach)],
        width: w,
        side: arm.side,
      });
      zones.push({ name: "pathway", id: `zone-pathway-${arm.side}`, shape: armZone(arm, r, reach, w) });
    }

    arena.ringOffsetsMm.forEach((d, ringIndex) => {
      const ring = ringIndex + 1;
      const linkLength = isqrt(2 * d * d);
      for (const link of LINKS) {
        const a = ARMS[link.from] as Arm;
        const b = ARMS[link.to] as Arm;
        const from = armPoint(a, d);
        const to = armPoint(b, d);
        const id = `cross-link-r${ring}-${link.name}`;
        crossLinks.push({ id, points: [from, to], width: w });
        zones.push({
          name: "pathway",
          id: `zone-${id}`,
          shape: {
            type: "rect",
            cx: Math.trunc((from.x + to.x) / 2),
            cz: Math.trunc((from.z + to.z) / 2),
            halfW: half(linkLength),
            halfD: half(w),
            yawDeg: link.yawDeg,
          },
        });
      }
    });

    return { zones, pathways, crossLinks };
  },
};
