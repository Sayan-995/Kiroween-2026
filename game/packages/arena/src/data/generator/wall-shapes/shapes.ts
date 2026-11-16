import type { WallShapeContext, WallShapeStrategy } from "../registries/index.js";
import { createPlanBuilder } from "./plan-builder.js";

export const STRAIGHT_ID = "straight";
export const L_ID = "L";
export const U_ID = "U";
export const CROSS_ID = "cross";
export const RING_OPENING_ID = "ring-opening";

/** Narrowest gap a ring opening leaves, and the smallest free width inside a U or ring. */
const MIN_OPENING_MM = 3000;
const MIN_INTERIOR_MM = 2400;

/** One straight run. `segmentCount` is the exact count. */
export const straightShape: WallShapeStrategy = {
  id: STRAIGHT_ID,
  minSegments: 2,
  maxSegments: 14,
  build(ctx: WallShapeContext) {
    const b = createPlanBuilder(ctx);
    b.run({ x: 0, z: 0 }, "+x", Math.max(2, ctx.segmentCount));
    return b.plans();
  },
};

/** Two arms meeting at a corner. The first arm covers the corner square. */
export const lShape: WallShapeStrategy = {
  id: L_ID,
  minSegments: 2,
  maxSegments: 16,
  build(ctx: WallShapeContext) {
    const t = ctx.thicknessMm;
    const n = Math.max(2, ctx.segmentCount);
    const first = Math.ceil(n / 2);
    const b = createPlanBuilder(ctx);
    b.run({ x: -t / 2, z: 0 }, "+x", first);
    b.run({ x: 0, z: t / 2 }, "+z", n - first);
    return b.plans();
  },
};

/**
 * A base with an upright at each end. The base grows until the free width between the uprights is
 * wide enough to walk into, so the count can exceed `segmentCount` for short segment lengths.
 */
export const uShape: WallShapeStrategy = {
  id: U_ID,
  minSegments: 3,
  maxSegments: 18,
  build(ctx: WallShapeContext) {
    const t = ctx.thicknessMm;
    const n = Math.max(3, ctx.segmentCount);
    const upright = Math.max(1, Math.floor(n / 4));
    let baseCount = Math.max(1, n - 2 * upright);
    const b = createPlanBuilder(ctx);
    while (b.peekLength(baseCount) < MIN_INTERIOR_MM + 2 * t) baseCount += 1;
    const baseLength = b.run({ x: 0, z: 0 }, "+x", baseCount);
    b.run({ x: t / 2, z: t / 2 }, "+z", upright);
    b.run({ x: baseLength - t / 2, z: t / 2 }, "+z", upright);
    return b.plans();
  },
};

/** A plus: four arms from the centre, the horizontal bar covering the middle. */
export const crossShape: WallShapeStrategy = {
  id: CROSS_ID,
  minSegments: 4,
  maxSegments: 20,
  build(ctx: WallShapeContext) {
    const t = ctx.thicknessMm;
    const n = Math.max(4, ctx.segmentCount);
    const base = Math.floor(n / 4);
    const extra = n % 4;
    const arm = (i: number): number => base + (i < extra ? 1 : 0);
    const b = createPlanBuilder(ctx);
    b.run({ x: -t / 2, z: 0 }, "+x", arm(0));
    b.run({ x: -t / 2, z: 0 }, "-x", arm(1));
    b.run({ x: 0, z: t / 2 }, "+z", arm(2));
    b.run({ x: 0, z: -t / 2 }, "-z", arm(3));
    return b.plans();
  },
};

/**
 * A rectangular ring of equal segments with the middle of one side left open. The opening is at
 * least 3 m wide, and the inside is at least 2.4 m across both ways. The count follows `segmentCount`
 * as closely as those two limits allow.
 */
export const ringOpeningShape: WallShapeStrategy = {
  id: RING_OPENING_ID,
  minSegments: 7,
  maxSegments: 30,
  build(ctx: WallShapeContext) {
    const t = ctx.thicknessMm;
    const length = ctx.segmentLengthsMm[0] as number;
    const open = Math.ceil(MIN_OPENING_MM / length);
    const minSide = Math.ceil(MIN_INTERIOR_MM / length);
    const minTop = Math.max(open + 2, Math.ceil((MIN_INTERIOR_MM + 2 * t) / length));
    const pairs = Math.floor((Math.max(ctx.segmentCount, 1) + open) / 2);
    const top = Math.max(minTop, Math.ceil(pairs / 2));
    const side = Math.max(minSide, pairs - top);
    const height = side * length;

    const b = createPlanBuilder(ctx);
    b.run({ x: 0, z: 0 }, "+x", top, length);
    b.run({ x: t / 2, z: t / 2 }, "+z", side, length);
    b.run({ x: top * length - t / 2, z: t / 2 }, "+z", side, length);
    const before = Math.floor((top - open) / 2);
    const rowZ = height + t;
    b.run({ x: 0, z: rowZ }, "+x", before, length);
    b.run({ x: (before + open) * length, z: rowZ }, "+x", top - open - before, length);
    return b.plans();
  },
};
