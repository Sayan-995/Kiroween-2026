import { describe, expect, it } from "vitest";
import type { Shape } from "../geometry/index.js";
import type { Layout, Placement } from "../layout/types.js";
import * as footprintApi from "./index.js";
import { createFootprintQuery } from "./footprint-query.js";

const rect = (cx: number, cz: number, halfW: number, halfD: number, yawDeg = 0): Shape => ({
  type: "rect",
  cx,
  cz,
  halfW,
  halfD,
  yawDeg,
});
const circle = (cx: number, cz: number, r: number): Shape => ({ type: "circle", cx, cz, r });

const placement = (id: string, kind: Placement["kind"], footprint?: Shape, zone?: Placement["zone"]): Placement => ({
  id,
  kind,
  asset: "a/b",
  position: { x: 0, y: 0, z: 0 },
  yaw: 0,
  scale: 1,
  ...(zone !== undefined ? { zone } : {}),
  ...(footprint !== undefined ? { footprint } : {}),
});

function layoutOf(width: number, depth: number, placements: Placement[], hide: Shape[] = []): Layout {
  return {
    header: {
      formatVersion: 1,
      arenaSize: { width, depth },
      config: { id: "t", hash: "h" },
      coordinateConvention: "x-east,z-south,y-up,metres",
      groundVariation: { enabled: false, tintRange: 0 },
      boundary: { topHeight: 1000, thickness: 2000 },
      zones: [],
      pathways: [],
      crossLinks: [],
    },
    placements,
    hidingAreas: hide.map((footprint, i) => ({ id: `h${i}`, cluster: `c${i}`, footprint })),
  };
}

const sample = (): Layout =>
  layoutOf(
    60000,
    60000,
    [
      placement("w2", "wall", rect(5000, 5000, 2000, 500), "wall_formation"),
      placement("w1", "wall", rect(-10000, 0, 1000, 1000, 45), "wall_formation"),
      placement("t1", "tree", circle(20000, -20000, 500), "pathway"),
      placement("p1", "plant"),
    ],
    [circle(-20000, 20000, 3000)],
  );

const values = <T>(r: { ok: boolean; value?: T }): T => {
  expect(r.ok).toBe(true);
  return r.value as T;
};

describe("createFootprintQuery", () => {
  const q = createFootprintQuery(sample());

  it("byKind sorts by id and excludes records without footprints", () => {
    expect(values(q.byKind("wall")).map((r) => r.id)).toEqual(["w1", "w2"]);
    expect(values(q.byKind("plant"))).toEqual([]);
  });

  it("keeps hiding records out of blocking queries", () => {
    expect(values(q.byKind("hiding")).map((r) => r.id)).toEqual(["hide:c0"]);
    expect(values(q.byZone("bush_cluster"))).toEqual([]);
    expect(values(q.atPoint({ x: -20000, z: 20000 }))).toEqual([]);
    expect(values(q.byRegion({ x: -30000, z: -30000 }, { x: 30000, z: 30000 })).map((r) => r.role)).not.toContain("hiding");
  });

  it("byZone filters by zone", () => {
    expect(values(q.byZone("pathway")).map((r) => r.id)).toEqual(["t1"]);
  });

  it("byRegion matches overlap and touch, and handles rotated rects exactly", () => {
    expect(values(q.byRegion({ x: 7000, z: 5000 }, { x: 8000, z: 6000 })).map((r) => r.id)).toEqual(["w2"]);
    expect(values(q.byRegion({ x: 7001, z: 5000 }, { x: 8000, z: 6000 }))).toEqual([]);
    // Corner of the 45 degree square: its bounding box corner is empty space.
    const hit = q.byRegion({ x: -9000, z: -1400 }, { x: -8900, z: -1300 });
    expect(values(hit)).toEqual([]);
    expect(values(q.byRegion({ x: -9300, z: -100 }, { x: -9000, z: 100 })).map((r) => r.id)).toEqual(["w1"]);
  });

  it("atPoint includes the boundary and returns empty when nothing matches", () => {
    expect(values(q.atPoint({ x: 7000, z: 5500 })).map((r) => r.id)).toEqual(["w2"]);
    expect(values(q.atPoint({ x: 0, z: 0 }))).toEqual([]);
  });

  it("isHiddenAt reports hiding areas", () => {
    expect(values(q.isHiddenAt({ x: -20000, z: 20000 }))).toBe(true);
    expect(values(q.isHiddenAt({ x: 0, z: 0 }))).toBe(false);
  });

  it("returns errors for bad arguments", () => {
    expect(q.byKind("snow").ok).toBe(false);
    expect(q.byZone("nowhere").ok).toBe(false);
    expect(q.byRegion({ x: 5, z: 0 }, { x: 1, z: 9 }).ok).toBe(false);
    expect(q.byRegion({ x: Number.NaN, z: 0 }, { x: 1, z: 9 }).ok).toBe(false);
    expect(q.atPoint({ x: Number.POSITIVE_INFINITY, z: 0 }).ok).toBe(false);
    expect(q.isHiddenAt({ x: 0, z: Number.NaN }).ok).toBe(false);
  });

  it("is repeatable", () => {
    expect(q.byKind("wall")).toEqual(q.byKind("wall"));
  });

  it("works for the smallest, a non-square and the largest arena", () => {
    for (const [w, d] of [
      [30000, 30000],
      [100000, 40000],
      [200000, 200000],
    ] as const) {
      const lq = createFootprintQuery(
        layoutOf(w, d, [placement("a", "rock", circle(w / 2 - 500, -d / 2 + 500, 400))]),
      );
      expect(values(lq.atPoint({ x: w / 2 - 500, z: -d / 2 + 500 })).map((r) => r.id)).toEqual(["a"]);
    }
  });

  it("exports no collision, damage, visibility or movement function", () => {
    const names = [...Object.keys(footprintApi), ...Object.keys(q)].join(" ");
    expect(names).not.toMatch(/collid|collision|damage|visib|move|movement/i);
  });
});
