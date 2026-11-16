import type { Mm } from "./arith.js";

/** Rectangle centred at (cx, cz), rotated by a whole number of degrees. */
export interface RectShape {
  readonly type: "rect";
  readonly cx: Mm;
  readonly cz: Mm;
  readonly halfW: Mm;
  readonly halfD: Mm;
  readonly yawDeg: number;
}

export interface CircleShape {
  readonly type: "circle";
  readonly cx: Mm;
  readonly cz: Mm;
  readonly r: Mm;
}

export type PrimitiveShape = RectShape | CircleShape;

export interface CompoundShape {
  readonly type: "compound";
  readonly parts: readonly PrimitiveShape[];
}

export type Shape = PrimitiveShape | CompoundShape;

export interface Bounds {
  readonly minX: Mm;
  readonly minZ: Mm;
  readonly maxX: Mm;
  readonly maxZ: Mm;
}

export interface ShapeOps {
  /** Boundary counts as inside. */
  contains(shape: Shape, x: Mm, z: Mm): boolean;
  /** Touching counts as overlap. */
  overlaps(a: Shape, b: Shape): boolean;
  /** 0 when overlapping, otherwise the gap rounded down. */
  distance(a: Shape, b: Shape): Mm;
  /** Smallest integer box that encloses the shape. */
  bounds(shape: Shape): Bounds;
}
