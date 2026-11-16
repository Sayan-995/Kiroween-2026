import { shapeOps, type CircleShape, type PrimitiveShape, type Shape } from "../../geometry/index.js";
import type { HidingArea, Placement, PointMm } from "../../layout/types.js";
import type { PipelineState, Stage } from "../pipeline.js";
import type { Rng } from "../rng.js";
import { createObstacleIndex } from "./obstacles.js";

/** Bushes per cluster the stage aims for, inside the 5 to 15 the bush rule allows. */
export const BUSH_CLUSTER_MIN_BUSHES = 5;
export const BUSH_CLUSTER_MAX_BUSHES = 10;
/** Largest distance from a cluster mean to a wall footprint or pathway vertex (the rule allows 4000). */
export const BUSH_ANCHOR_LIMIT_MM = 3900;
/** Largest offset of a bush from the point its cluster was drawn around. */
export const BUSH_SPREAD_MM = 2000;
export const BUSH_MIN_SPREAD_MM = 1300;
/** Closest two bush centres may be, inside a cluster and between clusters. */
export const BUSH_SPACING_MM = 900;
/** Free space kept between a bush centre and zones, walls and the arena edge. */
export const BUSH_CLEARANCE_MM = 500;
export const BUSH_EDGE_MARGIN_MM = 1500;
/** Radius of the circle that a bush adds to its cluster hiding area. */
export const HIDING_RADIUS_MM = 700;
/** Cluster centre tries that must hit the target quadrant before any quadrant is accepted. */
export const BUSH_TRIES_PER_QUADRANT = 400;
export const BUSH_TRIES_ANY_QUADRANT = 600;
const BUSH_POINT_TRIES = 40;
/** Quadrants the clusters must cover, as the bush rule requires. */
export const BUSH_MIN_QUADRANTS = 3;

/** Quadrant of a point, as the bush rule counts them: bit 0 is east (x >= 0), bit 1 is south (z >= 0). */
function quadrantOf(p: PointMm): number {
  return (p.x >= 0 ? 1 : 0) + (p.z >= 0 ? 2 : 0);
}

const pointShape = (p: PointMm): CircleShape => ({ type: "circle", cx: p.x, cz: p.z, r: 0 });

/**
 * Bush cluster stage. Draws the configured number of clusters. Cluster `k` aims for quadrant
 * `(start + k) mod 4`, so the quadrants are used round-robin. A cluster is drawn around a wall segment or
 * a pathway or cross-link vertex, so its mean sits within 4 m of one. Bushes keep clear of the zones
 * (corridors and centre), the blocking footprints, the arena edge and each other, have no footprint and
 * are in the `bush_cluster` zone. Each cluster gets one non-blocking compound hiding area made of a
 * circle around every bush.
 *
 * Throws when fewer clusters than the configured minimum fit, or the clusters cover fewer than three
 * quadrants, so the generator retries the attempt with another random stream.
 */
export const bushStage: Stage = (state: PipelineState, rng: Rng): PipelineState => {
  const { arena, config } = state;
  if (state.zoneLayout === undefined) throw new Error("bush stage needs the zone layout; run the zones stage first");
  if (config.theme.bush.length === 0) throw new Error("theme has no bush model");

  const index = createObstacleIndex(state, { zoneClearanceMm: BUSH_CLEARANCE_MM, blockingClearanceMm: BUSH_CLEARANCE_MM });
  const wallPlacements = state.placements.filter((p) => p.kind === "wall" && p.footprint !== undefined);
  const wallShapes: Shape[] = wallPlacements.map((p) => p.footprint as Shape);
  const vertices: PointMm[] = [];
  for (const path of [...state.zoneLayout.pathways, ...state.zoneLayout.crossLinks]) vertices.push(...path.points);

  const limits = {
    minX: -arena.halfWidthMm + BUSH_EDGE_MARGIN_MM,
    maxX: arena.halfWidthMm - BUSH_EDGE_MARGIN_MM,
    minZ: -arena.halfDepthMm + BUSH_EDGE_MARGIN_MM,
    maxZ: arena.halfDepthMm - BUSH_EDGE_MARGIN_MM,
  };
  const inside = (p: PointMm): boolean => p.x >= limits.minX && p.x <= limits.maxX && p.z >= limits.minZ && p.z <= limits.maxZ;

  const nearAnchor = (p: PointMm): boolean => {
    const limit = BUSH_ANCHOR_LIMIT_MM;
    if (vertices.some((v) => (v.x - p.x) ** 2 + (v.z - p.z) ** 2 <= limit * limit)) return true;
    const point = pointShape(p);
    return wallShapes.some((s) => shapeOps.distance(point, s) <= limit);
  };

  /** A point to draw a cluster around: a wall segment most of the time, otherwise a pathway vertex. */
  /** Vertices on the border of the target quadrant (an axis coordinate of 0 borders both sides). */
  const touches = (p: PointMm, target: number): boolean =>
    (p.x === 0 || (p.x > 0) === ((target & 1) === 1)) && (p.z === 0 || (p.z > 0) === ((target & 2) === 2));

  const drawCentre = (target: number | undefined): PointMm => {
    const walls = wallPlacements.filter((p) => target === undefined || quadrantOf(p.position) === target);
    const verts = vertices.filter((v) => target === undefined || touches(v, target));
    const useWall = walls.length > 0 && (verts.length === 0 || rng.chance(3, 4));
    const base: PointMm = useWall
      ? (() => {
          const p = rng.pick(walls);
          return { x: p.position.x, z: p.position.z };
        })()
      : rng.pick(verts.length > 0 ? verts : vertices);
    // Offsets lean into the target quadrant, so an anchor on an axis still gives a mean inside it.
    const sx = target === undefined ? 0 : target & 1 ? 1 : -1;
    const sz = target === undefined ? 0 : target & 2 ? 1 : -1;
    return {
      x: base.x + (sx === 0 ? rng.int(-3500, 3500) : sx * rng.int(0, 3500)),
      z: base.z + (sz === 0 ? rng.int(-3500, 3500) : sz * rng.int(0, 3500)),
    };
  };

  const drawBushes = (centre: PointMm, wanted: number): PointMm[] => {
    const chosen: PointMm[] = [];
    // A tighter spread fits the small pockets beside corridor junctions.
    const spread = rng.int(BUSH_MIN_SPREAD_MM, BUSH_SPREAD_MM);
    for (let i = 0; i < wanted; i += 1) {
      for (let t = 0; t < BUSH_POINT_TRIES; t += 1) {
        const p: PointMm = { x: centre.x + rng.int(-spread, spread), z: centre.z + rng.int(-spread, spread) };
        if ((p.x - centre.x) ** 2 + (p.z - centre.z) ** 2 > spread ** 2) continue;
        if (!inside(p)) continue;
        if (chosen.some((q) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < BUSH_SPACING_MM ** 2)) continue;
        if (index.blocked(pointShape(p))) continue;
        chosen.push(p);
        break;
      }
    }
    return chosen;
  };

  const wanted = rng.int(arena.counts.bushClusters.min, arena.counts.bushClusters.max);
  const firstQuadrant = rng.int(0, 3);
  const placements: Placement[] = [];
  const hidingAreas: HidingArea[] = [];
  const means: PointMm[] = [];

  for (let n = 1; n <= wanted; n += 1) {
    const target = (firstQuadrant + n - 1) % 4;
    let accepted: PointMm[] | undefined;
    for (let t = 0; t < BUSH_TRIES_PER_QUADRANT + BUSH_TRIES_ANY_QUADRANT && accepted === undefined; t += 1) {
      const centre = drawCentre(t < BUSH_TRIES_PER_QUADRANT ? target : undefined);
      if (!inside(centre)) continue;
      const bushes = drawBushes(centre, rng.int(BUSH_CLUSTER_MIN_BUSHES, BUSH_CLUSTER_MAX_BUSHES));
      if (bushes.length < BUSH_CLUSTER_MIN_BUSHES) continue;
      const mean: PointMm = {
        x: Math.floor(bushes.reduce((s, b) => s + b.x, 0) / bushes.length),
        z: Math.floor(bushes.reduce((s, b) => s + b.z, 0) / bushes.length),
      };
      if (t < BUSH_TRIES_PER_QUADRANT && quadrantOf(mean) !== target) continue;
      if (!nearAnchor(mean)) continue;
      accepted = bushes;
      means.push(mean);
    }
    if (accepted === undefined) break;

    const group = `cluster-${n}`;
    const parts: PrimitiveShape[] = [];
    accepted.forEach((p, i) => {
      index.add(`${group}-bush-${i + 1}`, pointShape(p), BUSH_SPACING_MM);
      parts.push({ type: "circle", cx: p.x, cz: p.z, r: HIDING_RADIUS_MM });
      placements.push({
        id: `bush-${n}-${String(i + 1).padStart(2, "0")}`,
        kind: "bush",
        asset: rng.pick(config.theme.bush),
        position: { x: p.x, y: 0, z: p.z },
        yaw: rng.int(0, 359),
        scale: 1,
        group,
        zone: "bush_cluster",
      });
    });
    hidingAreas.push({ id: `hiding-${n}`, cluster: group, footprint: { type: "compound", parts } });
  }

  if (hidingAreas.length < arena.counts.bushClusters.min) {
    throw new Error(`only ${hidingAreas.length} bush clusters fit, the configured minimum is ${arena.counts.bushClusters.min}`);
  }
  const quadrants = new Set(means.map(quadrantOf)).size;
  if (means.length > 0 && quadrants < BUSH_MIN_QUADRANTS) {
    throw new Error(`bush clusters cover ${quadrants} quadrants, at least ${BUSH_MIN_QUADRANTS} are needed`);
  }
  return { ...state, placements: [...state.placements, ...placements], hidingAreas: [...state.hidingAreas, ...hidingAreas] };
};
