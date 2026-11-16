import { normalizeDeg, shapeOps, type CircleShape, type Shape } from "../../geometry/index.js";
import type { Kind, Placement, PointMm } from "../../layout/types.js";
import type { AssetRegistry } from "../../registry/types.js";
import type { PipelineState, Stage } from "../pipeline.js";
import type { Rng } from "../rng.js";
import { createObstacleIndex } from "./obstacles.js";

export const COVER_GROUP_MIN_ITEMS = 2;
export const COVER_GROUP_MAX_ITEMS = 4;
/** Items of one group sit within this distance of the group centre, so any two are under 2 m apart. */
export const COVER_GROUP_RADIUS_MM = 900;
/** Closest centre distance between items of two different groups, so the groups never merge (the rule links at 2000). */
export const COVER_GROUP_SEPARATION_MM = 2100;
/** Free space between two cover items of one group. */
export const COVER_ITEM_GAP_MM = 100;
/** Free space kept between cover and zones, walls and bushes. */
export const COVER_CLEARANCE_MM = 400;
export const COVER_EDGE_MARGIN_MM = 1500;
export const COVER_GROUP_TRIES = 400;
const COVER_ITEM_TRIES = 40;
/** Space kept between the centre-zone group and the circle edge. */
const CENTER_MARGIN_MM = 2000;

export interface CoverStageOptions {
  readonly registry: AssetRegistry;
}

interface Item {
  readonly kind: "barrel" | "crate";
  readonly asset: string;
}

function footprintFor(registry: AssetRegistry, asset: string, at: PointMm, yawDeg: number): Shape {
  const hint = registry.get(asset)?.footprintHint;
  if (hint === undefined) throw new Error(`cover model "${asset}" has no footprint hint`);
  if (hint.type === "circle") return { type: "circle", cx: at.x, cz: at.z, r: hint.rMm };
  return { type: "rect", cx: at.x, cz: at.z, halfW: hint.halfWMm, halfD: hint.halfDMm, yawDeg: normalizeDeg(yawDeg) };
}

/**
 * Cover stage. Places the configured number of barrels and crates, split into the configured number of
 * groups of 2 to 4 items within 2 m of each other. The group count is raised or lowered only as far as
 * needed for the item total to fit groups of 2 to 4. Every enabled crate model is used at least once.
 * The first group sits inside the centre zone (4 items at most, so the centre limit holds); the other
 * groups keep clear of the centre, the corridors, the walls, the bushes and the arena edge, and at least
 * 2.1 m from every other group.
 *
 * Throws when a group does not fit or the counts cannot form groups, so the generator retries.
 */
export function createCoverStage(options: CoverStageOptions): Stage {
  return (state: PipelineState, rng: Rng): PipelineState => {
    const { arena, config } = state;
    if (state.zoneLayout === undefined) throw new Error("cover stage needs the zone layout; run the zones stage first");
    const { barrel: barrelModels, crate: crateModels } = config.theme;
    if (barrelModels.length === 0 || crateModels.length === 0) throw new Error("theme needs barrel and crate models");

    const barrels = rng.int(arena.counts.barrels.min, arena.counts.barrels.max);
    const crates = rng.int(arena.counts.crates.min, arena.counts.crates.max);
    const total = barrels + crates;
    if (crates < crateModels.length) {
      throw new Error(`${crates} crates cannot use all ${crateModels.length} enabled crate models`);
    }

    let groupCount = rng.int(arena.counts.coverGroups.min, arena.counts.coverGroups.max);
    groupCount = Math.max(Math.ceil(total / COVER_GROUP_MAX_ITEMS), Math.min(groupCount, Math.floor(total / COVER_GROUP_MIN_ITEMS)));
    if (groupCount < arena.counts.coverGroups.min) {
      throw new Error(`${total} cover items cannot form ${arena.counts.coverGroups.min} groups of at least ${COVER_GROUP_MIN_ITEMS}`);
    }

    // Items: every crate model once, the rest of the crates and the barrels at random, then shuffled into groups.
    const crateAssets = [...rng.shuffle(crateModels)];
    while (crateAssets.length < crates) crateAssets.push(rng.pick(crateModels));
    const items: Item[] = rng.shuffle([
      ...crateAssets.slice(0, crates).map((asset): Item => ({ kind: "crate", asset })),
      ...Array.from({ length: barrels }, (): Item => ({ kind: "barrel", asset: rng.pick(barrelModels) })),
    ]);

    // Group sizes: 2 each, then the rest handed out one at a time up to 4.
    const sizes: number[] = Array.from({ length: groupCount }, () => COVER_GROUP_MIN_ITEMS);
    let rest = total - COVER_GROUP_MIN_ITEMS * groupCount;
    while (rest > 0) {
      const open = sizes.map((s, i) => (s < COVER_GROUP_MAX_ITEMS ? i : -1)).filter((i) => i >= 0);
      const pick = rng.pick(open);
      sizes[pick] = (sizes[pick] as number) + 1;
      rest -= 1;
    }

    const index = createObstacleIndex(state, { zoneClearanceMm: COVER_CLEARANCE_MM, blockingClearanceMm: COVER_CLEARANCE_MM, skipCenter: true });
    for (const p of state.placements) {
      if (p.kind === "bush") index.add(p.id, { type: "circle", cx: p.position.x, cz: p.position.z, r: 0 }, COVER_CLEARANCE_MM + 400);
    }
    const centerZone = state.zoneLayout.zones.find((z) => z.name === "center");
    if (centerZone === undefined || centerZone.shape.type !== "circle") throw new Error("zone layout has no circular centre zone");
    const centre: CircleShape = centerZone.shape;

    const limits = {
      minX: -arena.halfWidthMm + COVER_EDGE_MARGIN_MM,
      maxX: arena.halfWidthMm - COVER_EDGE_MARGIN_MM,
      minZ: -arena.halfDepthMm + COVER_EDGE_MARGIN_MM,
      maxZ: arena.halfDepthMm - COVER_EDGE_MARGIN_MM,
    };
    const insideArena = (shape: Shape): boolean => {
      const b = shapeOps.bounds(shape);
      return b.minX >= limits.minX && b.maxX <= limits.maxX && b.minZ >= limits.minZ && b.maxZ <= limits.maxZ;
    };

    const added: Placement[] = [];
    const taken: PointMm[] = [];
    let itemCursor = 0;

    sizes.forEach((size, g) => {
      const groupItems = items.slice(itemCursor, itemCursor + size);
      itemCursor += size;
      const inCentre = g === 0;
      let result: { item: Item; at: PointMm; yaw: number; shape: Shape }[] | undefined;

      for (let t = 0; t < COVER_GROUP_TRIES && result === undefined; t += 1) {
        const c: PointMm = inCentre
          ? { x: rng.int(-(centre.r - CENTER_MARGIN_MM), centre.r - CENTER_MARGIN_MM), z: rng.int(-(centre.r - CENTER_MARGIN_MM), centre.r - CENTER_MARGIN_MM) }
          : { x: rng.int(limits.minX, limits.maxX), z: rng.int(limits.minZ, limits.maxZ) };
        if (inCentre && c.x * c.x + c.z * c.z > (centre.r - CENTER_MARGIN_MM) ** 2) continue;

        const placedHere: { item: Item; at: PointMm; yaw: number; shape: Shape }[] = [];
        let ok = true;
        for (const item of groupItems) {
          let found = false;
          for (let k = 0; k < COVER_ITEM_TRIES && !found; k += 1) {
            const at: PointMm = { x: c.x + rng.int(-COVER_GROUP_RADIUS_MM, COVER_GROUP_RADIUS_MM), z: c.z + rng.int(-COVER_GROUP_RADIUS_MM, COVER_GROUP_RADIUS_MM) };
            if ((at.x - c.x) ** 2 + (at.z - c.z) ** 2 > COVER_GROUP_RADIUS_MM ** 2) continue;
            if (taken.some((q) => (q.x - at.x) ** 2 + (q.z - at.z) ** 2 <= COVER_GROUP_SEPARATION_MM ** 2)) continue;
            const yaw = rng.int(0, 23) * 15;
            const shape = footprintFor(options.registry, item.asset, at, yaw);
            if (!insideArena(shape) || index.blocked(shape)) continue;
            if (!inCentre && shapeOps.distance(shape, centre) < COVER_CLEARANCE_MM) continue;
            if (placedHere.some((o) => shapeOps.distance(shape, o.shape) < COVER_ITEM_GAP_MM)) continue;
            placedHere.push({ item, at, yaw, shape });
            found = true;
          }
          if (!found) {
            ok = false;
            break;
          }
        }
        if (ok) result = placedHere;
      }
      if (result === undefined) throw new Error(`cover group ${g + 1} of ${groupCount} does not fit`);

      result.forEach(({ item, at, yaw, shape }, i) => {
        const id = `${item.kind}-${String(g + 1).padStart(2, "0")}-${i + 1}`;
        index.add(id, shape, COVER_ITEM_GAP_MM);
        taken.push(at);
        const kind: Kind = item.kind;
        added.push({
          id,
          kind,
          asset: item.asset,
          position: { x: at.x, y: 0, z: at.z },
          yaw: shape.type === "rect" ? shape.yawDeg : yaw,
          scale: 1,
          ...(inCentre ? { zone: "center" as const } : {}),
          footprint: shape,
        });
      });
    });

    return { ...state, placements: [...state.placements, ...added] };
  };
}
