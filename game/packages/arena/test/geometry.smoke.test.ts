import { describe, expect, it } from "vitest";
import {
  COSINE_TABLE,
  SINE_TABLE,
  createCheckedArith,
  createShapeOps,
  shapeOps,
  type RectShape,
  type Shape,
} from "../src/data/geometry/index.js";

const rect = (cx: number, cz: number, halfW: number, halfD: number, yawDeg = 0): RectShape => ({
  type: "rect",
  cx,
  cz,
  halfW,
  halfD,
  yawDeg,
});

describe("geometry smoke", () => {
  it("has 360-entry tables within one unit of Math.sin and Math.cos", () => {
    expect(SINE_TABLE).toHaveLength(360);
    expect(COSINE_TABLE).toHaveLength(360);
    for (let d = 0; d < 360; d += 1) {
      const r = (d * Math.PI) / 180;
      expect(Math.abs((SINE_TABLE[d] as number) - Math.sin(r) * 1e6)).toBeLessThanOrEqual(1);
      expect(Math.abs((COSINE_TABLE[d] as number) - Math.cos(r) * 1e6)).toBeLessThanOrEqual(1);
    }
  });

  it("treats the boundary as inside and touching as overlap", () => {
    expect(shapeOps.contains(rect(0, 0, 1000, 500), 1000, 500)).toBe(true);
    expect(shapeOps.contains(rect(0, 0, 1000, 500), 1001, 0)).toBe(false);
    expect(shapeOps.overlaps(rect(0, 0, 1000, 1000), rect(2000, 0, 1000, 1000))).toBe(true);
    expect(shapeOps.overlaps(rect(0, 0, 1000, 1000), rect(2001, 0, 1000, 1000))).toBe(false);
    expect(shapeOps.distance(rect(0, 0, 1000, 1000), rect(2500, 0, 1000, 1000))).toBe(500);
  });

  it("keeps every intermediate safe at the corners of a 200 m arena", () => {
    let max = 0;
    const ops = createShapeOps(createCheckedArith((v) => { max = Math.max(max, Math.abs(v)); }));
    const a: Shape = rect(-100_000, -100_000, 5_000, 2_000, 37);
    const b: Shape = rect(100_000, 100_000, 5_000, 2_000, 211);
    expect(ops.overlaps(a, b)).toBe(false);
    expect(ops.distance(a, b)).toBeGreaterThan(0);
    expect(ops.bounds(b).maxX).toBeGreaterThan(100_000);
    expect(max).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
  });

  it("handles rotated rects and compounds", () => {
    const diamond = rect(0, 0, 1000, 1000, 45);
    expect(shapeOps.contains(diamond, 1400, 0)).toBe(true);
    expect(shapeOps.contains(diamond, 1000, 1000)).toBe(false);
    const compound: Shape = { type: "compound", parts: [{ type: "circle", cx: 5000, cz: 0, r: 500 }, rect(0, 0, 100, 100)] };
    expect(shapeOps.overlaps(compound, { type: "circle", cx: 5500, cz: 500, r: 1 })).toBe(false);
    expect(shapeOps.overlaps(compound, { type: "circle", cx: 5500, cz: 0, r: 1 })).toBe(true);
    expect(shapeOps.bounds(compound).maxX).toBe(5500);
  });
});
