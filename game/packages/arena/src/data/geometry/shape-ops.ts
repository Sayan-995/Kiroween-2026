import { ceilDivNonNeg, floorDivNonNeg, isqrt, plainArith, type Arith, type Mm } from "./arith.js";
import type {
  Bounds,
  CircleShape,
  PrimitiveShape,
  RectShape,
  Shape,
  ShapeOps,
} from "./shape.js";
import { TRIG_SCALE, cosScaled, sinScaled } from "./trig.js";

const S = TRIG_SCALE;

/** Nearest integer of n / S, halves away from zero. */
function roundDivScale(n: number): number {
  const half = S / 2;
  return n >= 0 ? floorDivNonNeg(n + half, S) : -floorDivNonNeg(-n + half, S);
}

function partsOf(shape: Shape): readonly PrimitiveShape[] {
  if (shape.type !== "compound") return [shape];
  if (shape.parts.length === 0) {
    throw new RangeError("compound shape has no parts");
  }
  return shape.parts;
}

/**
 * Build shape operations on top of an arithmetic strategy. Every
 * multiplication and addition goes through `arith`, so a test can pass the
 * checked version and prove all intermediates stay safe integers.
 *
 * Table-scaled values (sine, cosine) are only ever multiplied by a plain
 * millimetre value, never by another table-scaled value.
 */
export function createShapeOps(arith: Arith = plainArith): ShapeOps {
  const { add, sub, mul } = arith;

  const sq = (v: number): number => mul(v, v);
  const dist2 = (dx: number, dz: number): number => add(sq(dx), sq(dz));

  /** Point in the local frame of a rect, scaled by S. */
  function toLocal(rect: RectShape, x: Mm, z: Mm): { lx: number; lz: number } {
    const c = cosScaled(rect.yawDeg);
    const s = sinScaled(rect.yawDeg);
    const dx = sub(x, rect.cx);
    const dz = sub(z, rect.cz);
    return {
      lx: add(mul(dx, c), mul(dz, s)),
      lz: sub(mul(dz, c), mul(dx, s)),
    };
  }

  /** Per-axis gap (mm, rounded down) between a point and a rect. 0 inside. */
  function pointRectGap(rect: RectShape, x: Mm, z: Mm): { ex: Mm; ez: Mm } {
    const { lx, lz } = toLocal(rect, x, z);
    const exScaled = Math.max(sub(Math.abs(lx), mul(rect.halfW, S)), 0);
    const ezScaled = Math.max(sub(Math.abs(lz), mul(rect.halfD, S)), 0);
    return { ex: floorDivNonNeg(exScaled, S), ez: floorDivNonNeg(ezScaled, S) };
  }

  function corners(rect: RectShape): readonly { x: Mm; z: Mm }[] {
    const c = cosScaled(rect.yawDeg);
    const s = sinScaled(rect.yawDeg);
    const out: { x: Mm; z: Mm }[] = [];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const lx = mul(sx, rect.halfW);
        const lz = mul(sz, rect.halfD);
        const wx = sub(mul(lx, c), mul(lz, s));
        const wz = add(mul(lx, s), mul(lz, c));
        out.push({ x: add(rect.cx, roundDivScale(wx)), z: add(rect.cz, roundDivScale(wz)) });
      }
    }
    return out;
  }

  function containsPrim(shape: PrimitiveShape, x: Mm, z: Mm): boolean {
    if (shape.type === "circle") {
      return dist2(sub(x, shape.cx), sub(z, shape.cz)) <= sq(shape.r);
    }
    const { lx, lz } = toLocal(shape, x, z);
    return Math.abs(lx) <= mul(shape.halfW, S) && Math.abs(lz) <= mul(shape.halfD, S);
  }

  /** One half of the separating axis test: the two axes of `a`. */
  function separatedOnAxesOf(a: RectShape, b: RectShape): boolean {
    const c = cosScaled(a.yawDeg);
    const s = sinScaled(a.yawDeg);
    const rel = b.yawDeg - a.yawDeg;
    const cr = Math.abs(cosScaled(rel));
    const sr = Math.abs(sinScaled(rel));
    const dx = sub(b.cx, a.cx);
    const dz = sub(b.cz, a.cz);

    const projX = Math.abs(add(mul(dx, c), mul(dz, s)));
    const reachX = add(mul(a.halfW, S), add(mul(b.halfW, cr), mul(b.halfD, sr)));
    if (projX > reachX) return true;

    const projZ = Math.abs(sub(mul(dz, c), mul(dx, s)));
    const reachZ = add(mul(a.halfD, S), add(mul(b.halfW, sr), mul(b.halfD, cr)));
    return projZ > reachZ;
  }

  function overlapsRectRect(a: RectShape, b: RectShape): boolean {
    return !(separatedOnAxesOf(a, b) || separatedOnAxesOf(b, a));
  }

  function overlapsCircleRect(circle: CircleShape, rect: RectShape): boolean {
    const { ex, ez } = pointRectGap(rect, circle.cx, circle.cz);
    return dist2(ex, ez) <= sq(circle.r);
  }

  function overlapsPrim(a: PrimitiveShape, b: PrimitiveShape): boolean {
    if (a.type === "circle" && b.type === "circle") {
      return dist2(sub(b.cx, a.cx), sub(b.cz, a.cz)) <= sq(add(a.r, b.r));
    }
    if (a.type === "rect" && b.type === "rect") return overlapsRectRect(a, b);
    return a.type === "circle"
      ? overlapsCircleRect(a, b as RectShape)
      : overlapsCircleRect(b as CircleShape, a);
  }

  function pointToRectDistance(rect: RectShape, x: Mm, z: Mm): Mm {
    const { ex, ez } = pointRectGap(rect, x, z);
    return isqrt(dist2(ex, ez));
  }

  function distancePrim(a: PrimitiveShape, b: PrimitiveShape): Mm {
    if (overlapsPrim(a, b)) return 0;
    if (a.type === "circle" && b.type === "circle") {
      const d = isqrt(dist2(sub(b.cx, a.cx), sub(b.cz, a.cz)));
      return Math.max(d - a.r - b.r, 0);
    }
    if (a.type === "rect" && b.type === "rect") {
      let best = Number.MAX_SAFE_INTEGER;
      for (const p of corners(b)) best = Math.min(best, pointToRectDistance(a, p.x, p.z));
      for (const p of corners(a)) best = Math.min(best, pointToRectDistance(b, p.x, p.z));
      return best;
    }
    const circle = (a.type === "circle" ? a : b) as CircleShape;
    const rect = (a.type === "rect" ? a : b) as RectShape;
    return Math.max(pointToRectDistance(rect, circle.cx, circle.cz) - circle.r, 0);
  }

  function boundsPrim(shape: PrimitiveShape): Bounds {
    if (shape.type === "circle") {
      return {
        minX: sub(shape.cx, shape.r),
        minZ: sub(shape.cz, shape.r),
        maxX: add(shape.cx, shape.r),
        maxZ: add(shape.cz, shape.r),
      };
    }
    const c = Math.abs(cosScaled(shape.yawDeg));
    const s = Math.abs(sinScaled(shape.yawDeg));
    const hx = ceilDivNonNeg(add(mul(shape.halfW, c), mul(shape.halfD, s)), S);
    const hz = ceilDivNonNeg(add(mul(shape.halfW, s), mul(shape.halfD, c)), S);
    return {
      minX: sub(shape.cx, hx),
      minZ: sub(shape.cz, hz),
      maxX: add(shape.cx, hx),
      maxZ: add(shape.cz, hz),
    };
  }

  return Object.freeze({
    contains(shape: Shape, x: Mm, z: Mm): boolean {
      return partsOf(shape).some((p) => containsPrim(p, x, z));
    },
    overlaps(a: Shape, b: Shape): boolean {
      const pb = partsOf(b);
      return partsOf(a).some((p) => pb.some((q) => overlapsPrim(p, q)));
    },
    distance(a: Shape, b: Shape): Mm {
      const pb = partsOf(b);
      let best = Number.MAX_SAFE_INTEGER;
      for (const p of partsOf(a)) {
        for (const q of pb) best = Math.min(best, distancePrim(p, q));
      }
      return best;
    },
    bounds(shape: Shape): Bounds {
      const parts = partsOf(shape).map(boundsPrim);
      return parts.reduce((acc, b) => ({
        minX: Math.min(acc.minX, b.minX),
        minZ: Math.min(acc.minZ, b.minZ),
        maxX: Math.max(acc.maxX, b.maxX),
        maxZ: Math.max(acc.maxZ, b.maxZ),
      }));
    },
  });
}

/** Shape operations with plain arithmetic. */
export const shapeOps: ShapeOps = createShapeOps();
