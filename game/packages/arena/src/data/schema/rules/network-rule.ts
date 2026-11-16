import { isqrt, shapeOps as defaultShapeOps, type Mm } from "../../geometry/index.js";
import type { ValidationError } from "../../layout/result.js";
import type { PathDef, PointMm, Side } from "../../layout/types.js";
import { SIDES } from "../../layout/types.js";
import type { LayoutRule, RuleContext } from "../rule-registry.js";
import { blockingFootprints, buildBlockingIndex } from "./blocking-footprints.js";
import type { RuleOptions } from "./overlap-rule.js";

/** Distance between clearance samples along a centre line (500 mm). */
export const CLEARANCE_SAMPLE_MM = 500;
/** Narrowest allowed corridor (2 m), measured as twice the clearance to the nearest blocker. */
export const MIN_CORRIDOR_WIDTH_MM = 2000;
/** Cross-links per ring for the default zone layout. */
export const CROSS_LINKS_PER_RING = 4;
/** Fewest pathways, one per side. */
export const MIN_PATHWAYS = 4;
/** Fewest cross-links. */
export const MIN_CROSS_LINKS = 2;

const sq = (v: number): number => v * v;

/** Distance in mm (rounded down) from a point to a segment, integer arithmetic. */
function distanceToSegment(p: PointMm, a: PointMm, b: PointMm): Mm {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = sq(dx) + sq(dz);
  const px = p.x - a.x;
  const pz = p.z - a.z;
  if (len2 === 0) return isqrt(sq(px) + sq(pz));
  const dot = px * dx + pz * dz;
  if (dot <= 0) return isqrt(sq(px) + sq(pz));
  if (dot >= len2) return isqrt(sq(p.x - b.x) + sq(p.z - b.z));
  const cross = Math.abs(px * dz - pz * dx);
  const len = isqrt(len2);
  return (cross - (cross % len)) / len;
}

function distanceToPolyline(p: PointMm, points: readonly PointMm[]): Mm {
  const first = points[0];
  if (first === undefined) return Number.MAX_SAFE_INTEGER;
  if (points.length === 1) return isqrt(sq(p.x - first.x) + sq(p.z - first.z));
  let best = Number.MAX_SAFE_INTEGER;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i] as PointMm;
    const b = points[i + 1] as PointMm;
    best = Math.min(best, distanceToSegment(p, a, b));
  }
  return best;
}

/** Centre-line samples every 500 mm along each segment, plus the final point. */
function samplePolyline(points: readonly PointMm[], stepMm: Mm): readonly PointMm[] {
  const out: PointMm[] = [];
  for (let i = 0; i + 1 < points.length; i += 1) {
    const a = points[i] as PointMm;
    const b = points[i + 1] as PointMm;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = isqrt(sq(dx) + sq(dz));
    if (len === 0) continue;
    const steps = (len - (len % stepMm)) / stepMm;
    for (let s = 0; s <= steps; s += 1) {
      out.push({ x: a.x + Math.trunc((dx * s * stepMm) / len), z: a.z + Math.trunc((dz * s * stepMm) / len) });
    }
  }
  const last = points[points.length - 1];
  if (last !== undefined) out.push(last);
  return out;
}

/** Union-find over a fixed number of nodes, owned by one validation. */
function createUnionFind(size: number): { union(a: number, b: number): void; find(a: number): number } {
  const parent = Array.from({ length: size }, (_, i) => i);
  const find = (a: number): number => {
    let r = a;
    while (parent[r] !== r) r = parent[r] as number;
    let c = a;
    while (parent[c] !== r) {
      const next = parent[c] as number;
      parent[c] = r;
      c = next;
    }
    return r;
  };
  return {
    find,
    union(a: number, b: number): void {
      parent[find(a)] = find(b);
    },
  };
}

/** Side whose edge the point touches within the tolerance, preferring the declared side. */
function sideReached(
  p: PointMm,
  declared: Side | undefined,
  halfW: Mm,
  halfD: Mm,
  tolerance: Mm,
): Side | undefined {
  const near: Readonly<Record<Side, boolean>> = {
    north: Math.abs(p.z + halfD) <= tolerance,
    south: Math.abs(p.z - halfD) <= tolerance,
    east: Math.abs(p.x - halfW) <= tolerance,
    west: Math.abs(p.x + halfW) <= tolerance,
  };
  if (declared !== undefined) return near[declared] ? declared : undefined;
  return SIDES.find((s) => near[s]);
}

/**
 * Rule 12: at least 4 pathways reaching all four sides, cross-links that match the configured rings
 * (at least 2, and 4 per ring), every corridor at least 2 m wide by clearance sampling every 500 mm,
 * and one connected network (centre, pathways and cross-links).
 */
export function createNetworkRule(options: RuleOptions = {}): LayoutRule {
  const ops = options.ops ?? defaultShapeOps;
  return {
    id: "network",
    check(ctx: RuleContext): readonly ValidationError[] {
      const errors: ValidationError[] = [];
      const { pathways, crossLinks, zones } = ctx.layout.header;
      const { halfWidthMm, halfDepthMm, centerRadiusMm } = ctx.arena;

      if (pathways.length < MIN_PATHWAYS) {
        errors.push({
          code: "network-too-few-pathways",
          path: "header.pathways",
          message: `Layout has ${pathways.length} pathways, at least ${MIN_PATHWAYS} are required`,
        });
      }
      const minLinks = Math.max(MIN_CROSS_LINKS, CROSS_LINKS_PER_RING * ctx.arena.crossLinkRings);
      if (crossLinks.length < minLinks) {
        errors.push({
          code: "network-too-few-cross-links",
          path: "header.crossLinks",
          message: `Layout has ${crossLinks.length} cross-links, ${minLinks} are required for ${ctx.arena.crossLinkRings} ring(s)`,
        });
      }

      // Sides reached.
      const reached = new Set<Side>();
      pathways.forEach((p, i) => {
        const end = p.points[p.points.length - 1];
        const side = end === undefined ? undefined : sideReached(end, p.side, halfWidthMm, halfDepthMm, p.width);
        if (side === undefined) {
          errors.push({
            code: "pathway-side-unreached",
            path: `header.pathways[${i}]`,
            message: `Pathway "${p.id}" does not end at an arena side`,
          });
        } else {
          reached.add(side);
        }
      });
      for (const side of SIDES) {
        if (!reached.has(side)) {
          errors.push({
            code: "network-side-unreached",
            path: "header.pathways",
            message: `No pathway reaches the ${side} side`,
          });
        }
      }

      // Width by clearance sampling.
      const centerZone = zones.find((z) => z.name === "center");
      const centerR = centerZone?.shape.type === "circle" ? centerZone.shape.r : centerRadiusMm;
      const items = blockingFootprints(ctx.layout);
      const index = buildBlockingIndex(ctx, items, ops);
      const minClearance = MIN_CORRIDOR_WIDTH_MM / 2;
      const checkWidth = (def: PathDef, path: string, label: string): void => {
        if (def.width < MIN_CORRIDOR_WIDTH_MM) {
          errors.push({
            code: "corridor-too-narrow",
            path: `${path}.width`,
            message: `${label} "${def.id}" is declared ${def.width} mm wide, under ${MIN_CORRIDOR_WIDTH_MM} mm`,
          });
        }
        for (const s of samplePolyline(def.points, CLEARANCE_SAMPLE_MM)) {
          if (sq(s.x) + sq(s.z) <= sq(centerR)) continue;
          const region = {
            minX: s.x - minClearance,
            minZ: s.z - minClearance,
            maxX: s.x + minClearance,
            maxZ: s.z + minClearance,
          };
          const point = { type: "circle", cx: s.x, cz: s.z, r: 0 } as const;
          for (const f of index.candidatesInRegion(region)) {
            const clearance = ops.distance(point, f.shape);
            if (clearance < minClearance) {
              errors.push({
                code: "corridor-too-narrow",
                path,
                placementId: f.id,
                message: `${label} "${def.id}" is narrower than ${MIN_CORRIDOR_WIDTH_MM} mm at (${s.x}, ${s.z}) mm, Placement "${f.id}" is ${clearance} mm from the centre line`,
              });
              return; // one error per corridor
            }
          }
        }
      };
      pathways.forEach((p, i) => checkWidth(p, `header.pathways[${i}]`, "Pathway"));
      crossLinks.forEach((c, i) => checkWidth(c, `header.crossLinks[${i}]`, "Cross-link"));

      // Connectivity. Node 0 is the centre, then pathways, then cross-links.
      const uf = createUnionFind(1 + pathways.length + crossLinks.length);
      pathways.forEach((p, i) => {
        const touchesCenter = distanceToPolyline({ x: 0, z: 0 }, p.points) <= centerR + p.width;
        if (touchesCenter) uf.union(0, 1 + i);
        else {
          errors.push({
            code: "pathway-not-at-center",
            path: `header.pathways[${i}]`,
            message: `Pathway "${p.id}" does not reach the center zone`,
          });
        }
      });
      crossLinks.forEach((c, i) => {
        const node = 1 + pathways.length + i;
        const ends = [c.points[0], c.points[c.points.length - 1]];
        const joined = ends.map((e) => {
          if (e === undefined) return -1;
          let best = -1;
          let bestDist = Number.MAX_SAFE_INTEGER;
          pathways.forEach((p, pi) => {
            const d = distanceToPolyline(e, p.points);
            if (d <= p.width && d < bestDist) {
              best = pi;
              bestDist = d;
            }
          });
          return best;
        });
        const [from, to] = joined as [number, number];
        if (from < 0 || to < 0 || from === to) {
          errors.push({
            code: "cross-link-unjoined",
            path: `header.crossLinks[${i}]`,
            message: `Cross-link "${c.id}" does not join two different pathways`,
          });
          return;
        }
        uf.union(node, 1 + from);
        uf.union(node, 1 + to);
      });
      const root = uf.find(0);
      const stray: string[] = [];
      pathways.forEach((p, i) => {
        if (uf.find(1 + i) !== root) stray.push(p.id);
      });
      crossLinks.forEach((c, i) => {
        if (uf.find(1 + pathways.length + i) !== root) stray.push(c.id);
      });
      if (stray.length > 0) {
        errors.push({
          code: "network-disconnected",
          path: "header.pathways",
          message: `Network is not one connected piece, disconnected: ${stray.join(", ")}`,
        });
      }
      return errors;
    },
  };
}
