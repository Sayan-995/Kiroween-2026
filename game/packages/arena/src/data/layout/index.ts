export {
  COORDINATE_CONVENTION,
  KINDS,
  LAYOUT_FORMAT_VERSION,
  SIDES,
  ZONE_NAMES,
  type HidingArea,
  type Kind,
  type Layout,
  type LayoutHeader,
  type PathDef,
  type Placement,
  type PointMm,
  type Side,
  type ZoneDef,
  type ZoneName,
} from "./types.js";
export type { Result, ValidationError } from "./result.js";
export { layoutJsonSchema, footprintJsonSchema, type LayoutJson } from "./schema.js";
export { createLayoutParser, type LayoutParser } from "./parser.js";
export { createLayoutPrinter, type LayoutPrinter } from "./printer.js";
export { buildHeader, verifyHeader, type HeaderBoundary, type HeaderGround } from "./header.js";
export { metresToMm, mmToMetresString, plainNumberString } from "./units.js";
