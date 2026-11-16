import { describe, expect, it } from "vitest";
import {
  COSINE_TABLE,
  SINE_TABLE,
  TRIG_SCALE,
  cosScaled,
  createCheckedArith,
  createShapeOps,
  isqrt,
  normalizeDeg,
  shapeOps,
  sinScaled,
  type CircleShape,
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
const circle = (cx: number, cz: number, r: number): CircleShape => ({ type: "circle", cx, cz, r });

/** 200 m by 200 m arena, millimetres. */
const HALF = 100_000;

describe("sine and cosine tables", () => {
  it("has 360 entries each within one unit of Math.sin and Math.cos", () => {
    expect(SINE_TABLE).toHaveLength(360);
    expect(COSINE_TABLE).toHaveLength(360);
    for (let d = 0; d < 360; d += 1) {
      const r = (d * Math.PI) / 180;
      expect(Math.abs((SINE_TABLE[d] as number) - Math.sin(r) * TRIG_SCALE)).toBeLessThanOrEqual(1);
      expect(Math.abs((COSINE_TABLE[d] as number) - Math.cos(r) * TRIG_SCALE)).toBeLessThanOrEqual(1);
    }
  });

  it("is exact at the cardinal angles", () => {
    expect([sinScaled(0), sinScaled(90), sinScaled(180), sinScaled(270)]).toEqual([0, 1e6, 0, -1e6]);
    expect([cosScaled(0), cosScaled(90), cosScaled(180), cosScaled(270)]).toEqual([1e6, 0, -1e6, 0]);
  });

  it("normalises negative and large angles and rejects fractions", () => {
    expect(normalizeDeg(-90)).toBe(270);
    expect(normalizeDeg(720 + 45)).toBe(45);
    expect(sinScaled(-30)).toBe(sinScaled(330));
    expect(() => normalizeDeg(12.5)).toThrow(RangeError);
  });
});

describe("checked arithmetic", () => {
  it("throws when a result or operand leaves the safe integer range", () => {
    const a = createCheckedArith();
    expect(() => a.mul(2 ** 30, 2 ** 30)).toThrow(RangeError);
    expect(() => a.add(Number.MAX_SAFE_INTEGER, 1)).toThrow(RangeError);
    expect(() => a.sub(0.5, 1)).toThrow(RangeError);
    expect(a.mul(100_000, 1_000_000)).toBe(1e11);
  });

  it("isqrt is an exact floor square root", () => {
    expect(isqrt(0)).toBe(0);
    expect(isqrt(80_000_000_000)).toBe(282_842);
    expect(isqrt(99)).toBe(9);
    expect(() => isqrt(-1)).toThrow(RangeError);
  });
});

describe("contains", () => {
  it("counts rect and circle boundaries as inside", () => {
    expect(shapeOps.contains(rect(0, 0, 1000, 500), -1000, -500)).toBe(true);
    expect(shapeOps.contains(rect(0, 0, 1000, 500), 0, 501)).toBe(false);
    expect(shapeOps.contains(circle(0, 0, 1000), 1000, 0)).toBe(true);
    expect(shapeOps.contains(circle(0, 0, 1000), 1001, 0)).toBe(false);
    expect(shapeOps.contains(circle(0, 0, 1000), 707, 707)).toBe(true);
    expect(shapeOps.contains(circle(0, 0, 1000), 708, 708)).toBe(false);
  });

  it("handles a rect rotated by 90 and by 45 degrees", () => {
    const r90 = rect(0, 0, 2000, 500, 90);
    expect(shapeOps.contains(r90, 0, 2000)).toBe(true);
    expect(shapeOps.contains(r90, 2000, 0)).toBe(false);
    const diamond = rect(0, 0, 1000, 1000, 45);
    expect(shapeOps.contains(diamond, 1414, 0)).toBe(true);
    expect(shapeOps.contains(diamond, 1416, 0)).toBe(false);
    expect(shapeOps.contains(diamond, 1000, 1000)).toBe(false);
  });

  it("is true when any part of a compound contains the point", () => {
    const c: Shape = { type: "compound", parts: [rect(0, 0, 100, 100), circle(5000, 0, 500)] };
    expect(shapeOps.contains(c, 100, 100)).toBe(true);
    expect(shapeOps.contains(c, 5500, 0)).toBe(true);
    expect(shapeOps.contains(c, 2500, 0)).toBe(false);
  });

  it("rejects an empty compound", () => {
    expect(() => shapeOps.contains({ type: "compound", parts: [] }, 0, 0)).toThrow(RangeError);
  });
});

describe("overlaps", () => {
  it("counts touching as overlap for every primitive pair", () => {
    expect(shapeOps.overlaps(rect(0, 0, 1000, 1000), rect(2000, 0, 1000, 1000))).toBe(true);
    expect(shapeOps.overlaps(rect(0, 0, 1000, 1000), rect(2000, 2000, 1000, 1000))).toBe(true);
    expect(shapeOps.overlaps(circle(0, 0, 1000), circle(2000, 0, 1000))).toBe(true);
    expect(shapeOps.overlaps(circle(0, 0, 1000), circle(2001, 0, 1000))).toBe(false);
    expect(shapeOps.overlaps(circle(3000, 0, 1000), rect(0, 0, 2000, 2000))).toBe(true);
    expect(shapeOps.overlaps(circle(3001, 0, 1000), rect(0, 0, 2000, 2000))).toBe(false);
  });

  it("separates a circle from a rect corner by the diagonal gap", () => {
    // Nearest corner of the rect is (1000, 1000); circle centre is 3000 and 4000 away.
    expect(shapeOps.overlaps(circle(4000, 5000, 5000), rect(0, 0, 1000, 1000))).toBe(true);
    expect(shapeOps.overlaps(circle(4000, 5000, 4999), rect(0, 0, 1000, 1000))).toBe(false);
  });

  it("handles rotated rects", () => {
    const diamond = rect(0, 0, 1000, 1000, 45);
    expect(shapeOps.overlaps(diamond, rect(2414, 0, 1000, 1000))).toBe(true);
    expect(shapeOps.overlaps(diamond, rect(2415, 0, 1000, 1000))).toBe(false);
    const r90 = rect(0, 0, 2000, 500, 90);
    expect(shapeOps.overlaps(r90, rect(0, 2500, 500, 500))).toBe(true);
    expect(shapeOps.overlaps(r90, rect(0, 2501, 500, 500))).toBe(false);
    // A thin rect rotated 45 degrees runs along the (+, +) diagonal.
    expect(shapeOps.overlaps(rect(0, 0, 5000, 100, 45), rect(2000, 2000, 200, 200))).toBe(true);
    expect(shapeOps.overlaps(rect(0, 0, 5000, 100, 45), rect(2000, -2000, 200, 200))).toBe(false);
  });

  it("is symmetric and works for compounds", () => {
    const c: Shape = { type: "compound", parts: [circle(-5000, 0, 500), circle(5000, 0, 500)] };
    const middle = rect(0, 0, 1000, 1000);
    expect(shapeOps.overlaps(c, middle)).toBe(false);
    expect(shapeOps.overlaps(middle, c)).toBe(false);
    const reach = rect(5000, 400, 1, 1);
    expect(shapeOps.overlaps(c, reach)).toBe(true);
    expect(shapeOps.overlaps(reach, c)).toBe(true);
  });
});

describe("distance", () => {
  it("is 0 when touching or overlapping", () => {
    expect(shapeOps.distance(rect(0, 0, 1000, 1000), rect(2000, 0, 1000, 1000))).toBe(0);
    expect(shapeOps.distance(circle(0, 0, 1000), circle(500, 0, 1000))).toBe(0);
    expect(shapeOps.distance(circle(0, 0, 500), rect(0, 0, 1000, 1000))).toBe(0);
  });

  it("measures axis-aligned gaps", () => {
    expect(shapeOps.distance(rect(0, 0, 1000, 1000), rect(2500, 0, 1000, 1000))).toBe(500);
    expect(shapeOps.distance(circle(0, 0, 1000), circle(5000, 0, 1000))).toBe(3000);
    expect(shapeOps.distance(circle(5000, 0, 1000), rect(0, 0, 1000, 1000))).toBe(3000);
  });

  it("measures the diagonal gap from a corner", () => {
    expect(shapeOps.distance(circle(4000, 5000, 1000), rect(0, 0, 1000, 1000))).toBe(4000);
    expect(shapeOps.distance(rect(0, 0, 1000, 1000), rect(4000, 5000, 1, 1))).toBe(4998);
  });

  it("is within one millimetre of the true gap for rotated rects", () => {
    const d = shapeOps.distance(rect(0, 0, 1000, 1000, 45), rect(3000, 0, 1000, 1000));
    expect(d).toBeGreaterThanOrEqual(585);
    expect(d).toBeLessThanOrEqual(586);
  });

  it("takes the minimum over compound parts and is symmetric", () => {
    const c: Shape = { type: "compound", parts: [circle(-9000, 0, 500), circle(5000, 0, 500)] };
    const r = rect(0, 0, 1000, 1000);
    expect(shapeOps.distance(c, r)).toBe(3500);
    expect(shapeOps.distance(r, c)).toBe(3500);
  });
});

describe("bounds", () => {
  it("is exact for aligned shapes and rounds up for rotated ones", () => {
    expect(shapeOps.bounds(rect(10, -20, 300, 100))).toEqual({ minX: -290, minZ: -120, maxX: 310, maxZ: 80 });
    expect(shapeOps.bounds(rect(0, 0, 300, 100, 90))).toEqual({ minX: -100, minZ: -300, maxX: 100, maxZ: 300 });
    expect(shapeOps.bounds(rect(0, 0, 300, 100, -90))).toEqual(shapeOps.bounds(rect(0, 0, 300, 100, 270)));
    expect(shapeOps.bounds(rect(0, 0, 1000, 1000, 45)).maxX).toBe(1415);
    expect(shapeOps.bounds(circle(5, 5, 10))).toEqual({ minX: -5, minZ: -5, maxX: 15, maxZ: 15 });
  });

  it("is the union of compound parts", () => {
    const c: Shape = { type: "compound", parts: [rect(0, 0, 100, 100), circle(5000, 2000, 500)] };
    expect(shapeOps.bounds(c)).toEqual({ minX: -100, minZ: -100, maxX: 5500, maxZ: 2500 });
  });
});

describe("shapes at the corners of a 200 m by 200 m arena (checked arithmetic)", () => {
  const corners = [
    [-HALF, -HALF],
    [HALF, -HALF],
    [-HALF, HALF],
    [HALF, HALF],
  ] as const;

  function checkedOps(): { ops: ReturnType<typeof createShapeOps>; max: () => number } {
    let max = 0;
    const ops = createShapeOps(
      createCheckedArith((v) => {
        max = Math.max(max, Math.abs(v));
      }),
    );
    return { ops, max: () => max };
  }

  it("contains the corner point of a shape flush to each corner", () => {
    const { ops } = checkedOps();
    for (const [x, z] of corners) {
      const sx = Math.sign(x);
      const sz = Math.sign(z);
      expect(ops.contains(rect(x - sx * 1000, z - sz * 1000, 1000, 1000), x, z)).toBe(true);
      expect(ops.contains(circle(x - sx * 1000, z, 1000), x, z)).toBe(true);
      expect(ops.contains(circle(x - sx * 1000, z, 1000), x + sx, z)).toBe(false);
    }
  });

  it("reports bounds that touch but do not pass the arena edge", () => {
    const { ops } = checkedOps();
    const b = ops.bounds(rect(HALF - 1415, HALF - 1415, 1000, 1000, 45));
    expect(b.maxX).toBe(HALF);
    expect(b.maxZ).toBe(HALF);
    expect(ops.bounds(rect(-HALF + 1000, -HALF + 1000, 1000, 1000)).minX).toBe(-HALF);
  });

  it("measures distance between shapes at opposite corners", () => {
    const { ops } = checkedOps();
    const a = circle(-HALF, -HALF, 1000);
    const b = circle(HALF, HALF, 1000);
    expect(ops.overlaps(a, b)).toBe(false);
    expect(ops.distance(a, b)).toBe(280_842);
    expect(ops.distance(b, a)).toBe(280_842);
    const ra = rect(-HALF + 1000, -HALF + 1000, 1000, 1000);
    const rb = rect(HALF - 1000, HALF - 1000, 1000, 1000);
    expect(ops.distance(ra, rb)).toBe(isqrt(196_000 ** 2 * 2));
  });

  it("overlaps and touches across a full yaw sweep without leaving safe integers", () => {
    const { ops, max } = checkedOps();
    for (let yaw = -360; yaw < 360; yaw += 1) {
      for (const [x, z] of corners) {
        const a = rect(x, z, 5000, 2000, yaw);
        const b = rect(-x, -z, 5000, 2000, yaw + 37);
        const compound: Shape = { type: "compound", parts: [a, circle(x, z, 3000)] };
        expect(ops.overlaps(a, a)).toBe(true);
        expect(ops.overlaps(compound, b)).toBe(false);
        expect(ops.distance(a, b)).toBeGreaterThan(0);
        expect(ops.contains(a, x, z)).toBe(true);
        ops.bounds(compound);
      }
    }
    expect(max()).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
  });

  it("matches plain arithmetic results", () => {
    const { ops } = checkedOps();
    const a = rect(HALF - 2000, -HALF + 2000, 3000, 1000, 33);
    const b = rect(HALF - 6000, -HALF + 3000, 3000, 1000, 118);
    expect(ops.overlaps(a, b)).toBe(shapeOps.overlaps(a, b));
    expect(ops.distance(a, b)).toBe(shapeOps.distance(a, b));
    expect(ops.bounds(a)).toEqual(shapeOps.bounds(a));
  });
});
