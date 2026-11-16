export { createCheckedArith, plainArith, isqrt, type Arith, type Mm } from "./arith.js";
export type {
  Bounds,
  CircleShape,
  CompoundShape,
  PrimitiveShape,
  RectShape,
  Shape,
  ShapeOps,
} from "./shape.js";
export { createShapeOps, shapeOps } from "./shape-ops.js";
export {
  COSINE_TABLE,
  SINE_TABLE,
  TRIG_SCALE,
  cosScaled,
  normalizeDeg,
  sinScaled,
} from "./trig.js";
