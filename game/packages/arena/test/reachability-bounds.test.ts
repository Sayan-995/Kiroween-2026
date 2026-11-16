import { describe, expect, it } from "vitest";
import { SMALL_40, createNobleHasher, resolve } from "../src/data/config/index.js";
import type { Shape } from "../src/data/geometry/index.js";
import type { Layout, PathDef, Placement } from "../src/data/layout/types.js";
import { createAssetRegistry } from "../src/data/registry/registry.js";
import type { RuleContext } from "../src/data/schema/rule-registry.js";
import { createReachabilityRule } from "../src/data/schema/rules/rules-10-14.js";
import type { ArenaConfig } from "../src/ports/index.js";

// Requirements 8.7 and 18.14: the reachability rule at the largest arena with a 250 mm cell
// (800 by 800 cells) stays within a bounded time and agrees with a coarser 1 m cell.

/**
 * Recorded baseline for one 800 x 800 cell run, in milliseconds. Measured about 60 ms on a
 * development machine; set to 250 ms for headroom. The test allows 10 times this value.
 */
const BASELINE_MS = 250;
const ALLOWED_FACTOR = 10;

const config: ArenaConfig = { ...SMALL_40, id: "reach-200", size: { width: 200, depth: 200 } };
const arena = resolve(config, createNobleHasher());
const registry = createAssetRegistry();
const HALF = arena.halfWidthMm;

const rock = (id: string, shape: Shape): Placement => ({
  id,
  kind: "rock",
  asset: "kenney/barrel",
  position: { x: 0, y: 0, z: 0 },
  yaw: 0,
  scale: 1,
  group: id,
  footprint: shape,
});
const wall = (id: string, cx: number, cz: number, halfW: number, halfD: number): Placement => ({
  ...rock(id, { type: "rect", cx, cz, halfW, halfD, yawDeg: 0 }),
  kind: "wall",
  group: "enclosure",
});

function scatter(): Placement[] {
  const out: Placement[] = [];
  let n = 0;
  for (let x = -HALF + 6000; x <= HALF - 6000; x += 6000) {
    for (let z = -HALF + 6000; z <= HALF - 6000; z += 6000) {
      if (Math.hypot(x, z) < arena.centerRadiusMm + 3000) continue;
      // Keep clear of the enclosure used by the failing variant.
      if (Math.abs(x - 60000) < 9000 && Math.abs(z - 60000) < 9000) continue;
      const shape: Shape =
        n % 2 === 0
          ? { type: "circle", cx: x, cz: z, r: 700 }
          : { type: "rect", cx: x, cz: z, halfW: 1200, halfD: 500, yawDeg: (n * 29) % 360 };
      out.push(rock(`s${String(n).padStart(5, "0")}`, shape));
      n += 1;
    }
  }
  return out;
}

const enclosure = (cx: number, cz: number): Placement[] => [
  wall("e-n", cx, cz - 3500, 4000, 500),
  wall("e-s", cx, cz + 3500, 4000, 500),
  wall("e-w", cx - 3500, cz, 500, 3000),
  wall("e-e", cx + 3500, cz, 500, 3000),
];

const layoutWith = (placements: readonly Placement[]): Layout => ({
  header: {
    formatVersion: 1,
    arenaSize: { width: arena.widthMm, depth: arena.depthMm },
    config: { id: arena.configId, hash: arena.configHash },
    coordinateConvention: "x-east,z-south,y-up,metres",
    groundVariation: { enabled: false, tintRange: 0 },
    boundary: { topHeight: arena.boundaryHeightMm, thickness: arena.boundaryThicknessMm },
    zones: [{ name: "center", id: "center", shape: { type: "circle", cx: 0, cz: 0, r: arena.centerRadiusMm } }],
    pathways: [] as PathDef[],
    crossLinks: [] as PathDef[],
  },
  placements,
  hidingAreas: [],
});

const rule = createReachabilityRule();
const check = (layout: Layout, cellMm: number): ReturnType<typeof rule.check> =>
  rule.check({ layout, arena: { ...arena, reachabilityCellMm: cellMm }, registry } as RuleContext);

describe("reachability at 200 m x 200 m (requirements 8.7, 18.14)", () => {
  it("uses an 800 by 800 cell grid with the default 250 mm cell", () => {
    expect(arena.reachabilityCellMm).toBe(250);
    expect(Math.ceil(arena.widthMm / 250)).toBe(800);
    expect(Math.ceil(arena.depthMm / 250)).toBe(800);
  });

  it("finishes within 10 times the recorded baseline", () => {
    const layout = layoutWith(scatter());
    expect(layout.placements.length).toBeGreaterThan(500);
    const started = performance.now();
    const errors = check(layout, 250);
    const elapsedMs = performance.now() - started;
    expect(errors).toEqual([]);
    expect(elapsedMs).toBeLessThanOrEqual(BASELINE_MS * ALLOWED_FACTOR);
  });

  it("gives the same pass result with a 1 m cell", () => {
    const layout = layoutWith(scatter());
    expect(check(layout, 250)).toEqual([]);
    expect(check(layout, 1000)).toEqual([]);
  });

  it("gives the same fail result with a 1 m cell", () => {
    const layout = layoutWith([...scatter(), ...enclosure(60000, 60000)]);
    const fine = check(layout, 250);
    const coarse = check(layout, 1000);
    expect(fine.map((e) => e.code)).toEqual(["unreachable-region"]);
    expect(coarse.map((e) => e.code)).toEqual(["unreachable-region"]);
  });
});
