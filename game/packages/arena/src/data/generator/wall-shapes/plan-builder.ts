import { TRIG_SCALE, cosScaled, normalizeDeg, sinScaled } from "../../geometry/index.js";
import type { WallSegmentPlan, WallShapeContext } from "../registries/index.js";

export type RunDirection = "+x" | "-x" | "+z" | "-z";

export interface LocalPoint {
  readonly x: number;
  readonly z: number;
}

/** Nearest integer of n / TRIG_SCALE, halves away from zero, never negative zero. */
function roundScaled(n: number): number {
  const half = TRIG_SCALE / 2;
  const v = n >= 0 ? Math.floor((n + half) / TRIG_SCALE) : -Math.floor((-n + half) / TRIG_SCALE);
  return v === 0 ? 0 : v;
}

/**
 * Collects the segments of one formation. Shapes describe the formation in a local frame (x along the
 * formation, z across it, origin at the formation origin) as straight runs of segments. The builder
 * turns each run into segment plans and rotates and moves them into world coordinates.
 */
export interface PlanBuilder {
  /** Total length of the next `count` segments of the length pattern, without adding them. */
  peekLength(count: number): number;
  /**
   * Add `count` segments end to end, starting at the centre line point `start` and walking in
   * `direction`. Segment lengths follow the context pattern unless `fixedLengthMm` is given.
   * Returns the total length of the run.
   */
  run(start: LocalPoint, direction: RunDirection, count: number, fixedLengthMm?: number): number;
  plans(): readonly WallSegmentPlan[];
}

export function createPlanBuilder(ctx: WallShapeContext): PlanBuilder {
  const lengths = ctx.segmentLengthsMm;
  if (lengths.length === 0) throw new RangeError("wall shape context has no segment lengths");
  const c = cosScaled(ctx.yawDeg);
  const s = sinScaled(ctx.yawDeg);
  const out: WallSegmentPlan[] = [];
  let used = 0;

  const lengthAt = (index: number): number => lengths[index % lengths.length] as number;

  return {
    peekLength(count: number): number {
      let total = 0;
      for (let i = 0; i < count; i += 1) total += lengthAt(used + i);
      return total;
    },
    run(start, direction, count, fixedLengthMm): number {
      const horizontal = direction === "+x" || direction === "-x";
      const sign = direction === "+x" || direction === "+z" ? 1 : -1;
      let offset = 0;
      for (let i = 0; i < count; i += 1) {
        const length = fixedLengthMm ?? lengthAt(used);
        used += 1;
        const mid = sign * (offset + length / 2);
        const lx = start.x + (horizontal ? mid : 0);
        const lz = start.z + (horizontal ? 0 : mid);
        out.push({
          centerMm: {
            x: ctx.originMm.x + roundScaled(lx * c - lz * s),
            z: ctx.originMm.z + roundScaled(lx * s + lz * c),
          },
          lengthMm: length,
          thicknessMm: ctx.thicknessMm,
          heightMm: ctx.heightMm,
          yawDeg: normalizeDeg(ctx.yawDeg + (horizontal ? 0 : 90)),
        });
        offset += length;
      }
      return offset;
    },
    plans(): readonly WallSegmentPlan[] {
      return out;
    },
  };
}
