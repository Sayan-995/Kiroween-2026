import { describe, expect, it } from "vitest";
import { shapeOps, type Shape } from "../geometry/index.js";
import { createSpatialIndex, deriveCellMm, type IndexedFootprint } from "./spatial-index.js";

const rect = (cx: number, cz: number, halfW: number, halfD: number, yawDeg = 0): Shape => ({
  type: "rect",
  cx,
  cz,
  halfW,
  halfD,
  yawDeg,
});

const make = (cellMm = 2000) =>
  createSpatialIndex<IndexedFootprint>({ cellMm, halfWidthMm: 30000, halfDepthMm: 30000 });

describe("deriveCellMm", () => {
  it("is 2 m for every allowed size", () => {
    for (const side of [30000, 60000, 100000, 200000]) {
      expect(deriveCellMm(side, 30000)).toBe(2000);
      expect(Math.ceil(side / deriveCellMm(side, side))).toBeLessThanOrEqual(100);
    }
  });

  it("keeps at most 100 cells per axis if the size grows", () => {
    const cell = deriveCellMm(400000, 400000);
    expect(cell).toBe(4000);
    expect(Math.ceil(400000 / cell)).toBeLessThanOrEqual(100);
  });
});

describe("createSpatialIndex", () => {
  it("covers the half-extents with the right cell count", () => {
    const index = make();
    expect(index.columns).toBe(30);
    expect(index.rows).toBe(30);
    const wide = createSpatialIndex({ cellMm: 2000, halfWidthMm: 100000, halfDepthMm: 15000 });
    expect([wide.columns, wide.rows]).toEqual([100, 15]);
  });

  it("rejects bad arguments and more than 100 cells per axis", () => {
    expect(() => make(0)).toThrow(RangeError);
    expect(() => make(1.5)).toThrow(RangeError);
    expect(() => createSpatialIndex({ cellMm: 1000, halfWidthMm: 60000, halfDepthMm: 1000 })).toThrow(
      RangeError,
    );
    expect(() => createSpatialIndex({ cellMm: 2000, halfWidthMm: 0, halfDepthMm: 1000 })).toThrow(
      RangeError,
    );
  });

  it("returns point candidates near the point only", () => {
    const index = make();
    index.insert({ id: "a", shape: rect(0, 0, 500, 500) });
    index.insert({ id: "b", shape: rect(20000, 20000, 500, 500) });
    expect(index.candidatesAtPoint(0, 0).map((e) => e.id)).toEqual(["a"]);
    expect(index.candidatesAtPoint(20000, 20000).map((e) => e.id)).toEqual(["b"]);
    expect(index.candidatesAtPoint(-20000, 5000)).toEqual([]);
  });

  it("returns region candidates once each, in insertion order", () => {
    const index = make();
    index.insert({ id: "big", shape: rect(0, 0, 9000, 9000) });
    index.insert({ id: "small", shape: rect(100, 100, 100, 100) });
    index.insert({ id: "far", shape: rect(-25000, -25000, 100, 100) });
    const ids = index.candidatesInRegion({ minX: -5000, minZ: -5000, maxX: 5000, maxZ: 5000 }).map((e) => e.id);
    expect(ids).toEqual(["big", "small"]);
    expect(index.size).toBe(3);
  });

  it("counts touching regions as candidates and rejects inverted regions", () => {
    const index = make();
    index.insert({ id: "a", shape: rect(0, 0, 1000, 1000) });
    expect(index.candidatesInRegion({ minX: 1000, minZ: 0, maxX: 2000, maxZ: 0 })).toHaveLength(1);
    expect(index.candidatesInRegion({ minX: 5, minZ: 0, maxX: 0, maxZ: 0 })).toEqual([]);
  });

  it("keeps footprints outside the covered area findable", () => {
    const index = make();
    index.insert({ id: "wall", shape: rect(0, 31000, 30000, 1000) });
    expect(index.candidatesAtPoint(0, 31500).map((e) => e.id)).toEqual(["wall"]);
    expect(index.candidatesInRegion({ minX: -100, minZ: 30500, maxX: 100, maxZ: 40000 })).toHaveLength(1);
  });

  it("indexes rotated and compound shapes by their bounds", () => {
    const index = make();
    const compound: Shape = {
      type: "compound",
      parts: [
        { type: "circle", cx: -10000, cz: 0, r: 500 },
        { type: "circle", cx: 10000, cz: 0, r: 500 },
      ],
    };
    index.insert({ id: "c", shape: compound });
    index.insert({ id: "r", shape: rect(0, 10000, 3000, 200, 45) });
    expect(index.candidatesAtPoint(10000, 0).map((e) => e.id)).toEqual(["c"]);
    expect(index.candidatesAtPoint(2000, 11900).map((e) => e.id)).toEqual(["r"]);
  });

  it("never misses an exact overlap (candidates are a superset)", () => {
    const index = make();
    const shapes: Shape[] = [];
    for (let i = 0; i < 60; i += 1) {
      const s = rect(((i * 7919) % 50000) - 25000, ((i * 104729) % 50000) - 25000, 300 + (i % 5) * 400, 500, (i * 37) % 360);
      shapes.push(s);
      index.insert({ id: `p${i}`, shape: s });
    }
    const probe = rect(1000, -2000, 4000, 3000, 30);
    const exact = shapes.map((s, i) => (shapeOps.overlaps(s, probe) ? `p${i}` : null)).filter((x) => x !== null);
    const ids = new Set(index.candidatesInRegion(shapeOps.bounds(probe)).map((e) => e.id));
    for (const id of exact) expect(ids.has(id as string)).toBe(true);
  });

  it("isolates state between instances", () => {
    const a = make();
    const b = make();
    a.insert({ id: "a", shape: rect(0, 0, 100, 100) });
    expect(b.size).toBe(0);
    expect(b.candidatesAtPoint(0, 0)).toEqual([]);
  });
});
