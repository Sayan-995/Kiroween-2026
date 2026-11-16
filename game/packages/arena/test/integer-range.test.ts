import { describe, expect, it } from "vitest";
import { SMALL_40, createNobleHasher, resolve } from "../src/data/config/index.js";
import { createCheckedArith, createShapeOps, type Shape } from "../src/data/geometry/index.js";
import type { Layout, PathDef, Placement } from "../src/data/layout/types.js";
import { createAssetRegistry } from "../src/data/registry/registry.js";
import type { LayoutRule, RuleContext } from "../src/data/schema/rule-registry.js";
import {
  createCenterRule,
  createNetworkRule,
  createOverlapRule,
  createReachabilityRule,
} from "../src/data/schema/rules/rules-10-14.js";
import type { ArenaConfig } from "../src/ports/index.js";

// Requirements 8.7 and 18.14: no intermediate value in the rule code leaves the safe integer range
// at the largest arena (200 m x 200 m, coordinates up to +-100,000 mm).

const config: ArenaConfig = { ...SMALL_40, id: "range-200", size: { width: 200, depth: 200 } };
const arena = resolve(config, createNobleHasher());
const registry = createAssetRegistry();
const HALF = arena.halfWidthMm;

function checkedOps(): { ops: ReturnType<typeof createShapeOps>; stats: { count: number; max: number } } {
  const stats = { count: 0, max: 0 };
  const arith = createCheckedArith((v) => {
    stats.count += 1;
    if (Math.abs(v) > stats.max) stats.max = Math.abs(v);
  });
  return { ops: createShapeOps(arith), stats };
}

const path = (id: string, x: number, z: number, side?: PathDef["side"]): PathDef => ({
  id,
  points: [
    { x: 0, z: 0 },
    { x, z },
  ],
  width: 4000,
  ...(side !== undefined ? { side } : {}),
});

const link = (id: string, a: [number, number], b: [number, number]): PathDef => ({
  id,
  points: [
    { x: a[0], z: a[1] },
    { x: b[0], z: b[1] },
  ],
  width: 4000,
});

function synthetic(): Layout {
  const crossLinks: PathDef[] = [];
  arena.ringOffsetsMm.forEach((o, i) => {
    crossLinks.push(
      link(`c${i}-ne`, [0, -o], [o, 0]),
      link(`c${i}-es`, [o, 0], [0, o]),
      link(`c${i}-sw`, [0, o], [-o, 0]),
      link(`c${i}-wn`, [-o, 0], [0, -o]),
    );
  });
  const placements: Placement[] = [];
  let n = 0;
  const lattice = 8000;
  for (let x = -HALF + 4000; x <= HALF - 4000; x += lattice) {
    for (let z = -HALF + 4000; z <= HALF - 4000; z += lattice) {
      const nearAxis = Math.abs(x) <= 8000 || Math.abs(z) <= 8000;
      const nearRing = arena.ringOffsetsMm.some((o) => Math.abs(Math.abs(x) + Math.abs(z) - o) < 7000);
      if (nearAxis || nearRing || Math.hypot(x, z) < arena.centerRadiusMm + 4000) continue;
      const kind = n % 3;
      const footprint: Shape =
        kind === 0
          ? { type: "rect", cx: x, cz: z, halfW: 1500, halfD: 400, yawDeg: (n * 37) % 360 }
          : kind === 1
            ? { type: "circle", cx: x, cz: z, r: 600 }
            : {
                type: "compound",
                parts: [
                  { type: "rect", cx: x, cz: z, halfW: 800, halfD: 300, yawDeg: 90 },
                  { type: "circle", cx: x + 1200, cz: z, r: 500 },
                ],
              };
      placements.push({
        id: `p${String(n).padStart(5, "0")}`,
        kind: kind === 0 ? "wall" : kind === 1 ? "tree" : "rock",
        asset: "kenney/barrel",
        position: { x, y: 0, z: 0 },
        yaw: 0,
        scale: 1,
        group: `g${n}`,
        footprint,
      });
      n += 1;
    }
  }
  return {
    header: {
      formatVersion: 1,
      arenaSize: { width: arena.widthMm, depth: arena.depthMm },
      config: { id: arena.configId, hash: arena.configHash },
      coordinateConvention: "x-east,z-south,y-up,metres",
      groundVariation: { enabled: false, tintRange: 0 },
      boundary: { topHeight: arena.boundaryHeightMm, thickness: arena.boundaryThicknessMm },
      zones: [{ name: "center", id: "center", shape: { type: "circle", cx: 0, cz: 0, r: arena.centerRadiusMm } }],
      pathways: [
        path("p-n", 0, -HALF, "north"),
        path("p-s", 0, HALF, "south"),
        path("p-e", HALF, 0, "east"),
        path("p-w", -HALF, 0, "west"),
      ],
      crossLinks,
    },
    placements,
    hidingAreas: [],
  };
}

const run = (rule: LayoutRule, layout: Layout): ReturnType<LayoutRule["check"]> =>
  rule.check({ layout, arena, registry } as RuleContext);

describe("integer range at 200 m x 200 m (requirements 8.7, 18.14)", () => {
  it("resolves the largest arena with the expected extents", () => {
    expect(arena.widthMm).toBe(200000);
    expect(arena.depthMm).toBe(200000);
    expect(arena.reachabilityCellMm).toBe(250);
    expect(Number.isSafeInteger(arena.widthMm * arena.depthMm)).toBe(true);
  });

  it("keeps geometry operations at the arena corners inside the safe range", () => {
    const { ops, stats } = checkedOps();
    const far = HALF;
    const a: Shape = { type: "rect", cx: -far, cz: -far, halfW: 5000, halfD: 2000, yawDeg: 359 };
    const b: Shape = { type: "rect", cx: far, cz: far, halfW: 5000, halfD: 2000, yawDeg: 45 };
    const c: Shape = { type: "circle", cx: far, cz: -far, r: 30000 };
    const d: Shape = {
      type: "compound",
      parts: [
        { type: "rect", cx: far, cz: far, halfW: 3000, halfD: 1000, yawDeg: 17 },
        { type: "circle", cx: far - 4000, cz: far, r: 1000 },
      ],
    };
    expect(ops.distance(a, b)).toBeGreaterThan(0);
    expect(ops.distance(a, c)).toBeGreaterThan(0);
    expect(ops.overlaps(b, d)).toBe(true);
    expect(ops.overlaps(a, c)).toBe(false);
    expect(ops.contains(d, far, far)).toBe(true);
    for (const s of [a, b, c, d]) expect(ops.bounds(s).maxX).toBeLessThanOrEqual(2 * far);
    expect(stats.count).toBeGreaterThan(0);
    expect(stats.max).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
  });

  it("runs the overlap, center and network rules with checked arithmetic", () => {
    const layout = synthetic();
    expect(layout.placements.length).toBeGreaterThan(200);
    const { ops, stats } = checkedOps();
    expect(run(createOverlapRule({ ops }), layout)).toEqual([]);
    expect(run(createCenterRule({ ops }), layout)).toEqual([]);
    expect(run(createNetworkRule({ ops }), layout)).toEqual([]);
    expect(stats.count).toBeGreaterThan(0);
    expect(stats.max).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
  });

  it("runs the reachability rule with checked arithmetic", () => {
    const { ops, stats } = checkedOps();
    expect(run(createReachabilityRule({ ops }), synthetic())).toEqual([]);
    expect(stats.count).toBeGreaterThan(0);
    expect(stats.max).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
  });

  it("keeps the grid index arithmetic exact", () => {
    const cols = Math.ceil(arena.widthMm / arena.reachabilityCellMm);
    const rows = Math.ceil(arena.depthMm / arena.reachabilityCellMm);
    expect(cols * rows).toBe(640000);
    expect(Number.isSafeInteger(cols * rows)).toBe(true);
    // The queue is an Int32Array, so the cell count must fit in 31 bits.
    expect(cols * rows).toBeLessThan(2 ** 31);
  });
});
