export {
  createFootprintQuery,
  type FootprintQuery,
  type FootprintQueryOptions,
  type FootprintRecord,
  type QueryError,
  type QueryPoint,
} from "./footprint-query.js";
export {
  MAX_CELLS_PER_AXIS,
  MIN_CELL_MM,
  createSpatialIndex,
  deriveCellMm,
  type IndexedFootprint,
  type SpatialIndex,
  type SpatialIndexOptions,
} from "./spatial-index.js";
