import type { ArenaConfig, CountSpec } from '../../ports/arena-config.js';
import type { Hasher } from '../../ports/hasher.js';
import { COUNT_CATEGORIES, HARD_COUNT_BOUNDS, hardMaxFor, MIN_CENTER_RADIUS_MM, type CountCategory } from './hard-bounds.js';
import { hashConfig } from './print.js';
import { ceilDiv, toMilli } from './units.js';

export interface ResolvedArena {
  readonly widthMm: number;
  readonly depthMm: number;
  readonly halfWidthMm: number;
  readonly halfDepthMm: number;
  readonly areaMm2: number;
  readonly centerRadiusMm: number;
  readonly corridorWidthMm: number;
  readonly crossLinkRings: number;
  readonly ringOffsetsMm: readonly number[];
  readonly boundaryHeightMm: number;
  readonly boundaryThicknessMm: number;
  readonly tileMm: number;
  readonly tileColumns: number;
  readonly tileRows: number;
  readonly tintRangeMilli: number;
  readonly agentRadiusMm: number;
  readonly reachabilityCellMm: number;
  readonly spatialCellMm: number;
  readonly counts: Readonly<Record<CountCategory, { readonly min: number; readonly max: number }>>;
  readonly triangleBudget: number;
  readonly glbSizeLimitBytes: number;
  readonly configId: string;
  readonly configHash: string;
}

export const AUTO_CORRIDOR_WIDTH_MM = 4000;
export const AUTO_REACHABILITY_CELL_MM = 250;
export const MIN_SPATIAL_CELL_MM = 2000;

/** Whole millimetres of an already validated metre value. */
function mm(metres: number): number {
  const v = toMilli(metres);
  if (v === undefined) throw new RangeError(`not a millimetre value: ${String(metres)}`);
  return v;
}

export interface DerivedGeometry {
  readonly centerRadiusMm: number;
  readonly corridorWidthMm: number;
  readonly crossLinkRings: number;
  readonly ringOffsetsMm: readonly number[];
}

/** Centre radius, corridor width, ring count and ring offsets, in integer millimetres. */
export function deriveGeometry(config: ArenaConfig): DerivedGeometry {
  const widthMm = mm(config.size.width);
  const depthMm = mm(config.size.depth);
  const minSide = Math.min(widthMm, depthMm);
  const halfMin = Math.floor(minSide / 2);

  const r = config.centerZone.radius;
  const centerRadiusMm = r === 'auto' ? Math.max(MIN_CENTER_RADIUS_MM, Math.floor((minSide * 15) / 100)) : mm(r);
  const w = config.corridors.width;
  const corridorWidthMm = w === 'auto' ? AUTO_CORRIDOR_WIDTH_MM : mm(w);
  const rings = config.corridors.crossLinkRings;
  // Nearest integer of minSide / 60000, halves rounded up, minimum 1.
  const crossLinkRings = rings === 'auto' ? Math.max(1, Math.floor((minSide + 30000) / 60000)) : rings;

  const cMin = centerRadiusMm + corridorWidthMm;
  const span = 8 * halfMin - 10 * cMin;
  const ringOffsetsMm: number[] = [];
  for (let i = 1; i <= crossLinkRings; i += 1) {
    ringOffsetsMm.push(cMin + Math.floor((span * i) / (10 * crossLinkRings)));
  }
  return { centerRadiusMm, corridorWidthMm, crossLinkRings, ringOffsetsMm };
}

function resolveCount(spec: CountSpec, category: CountCategory, widthMm: number, depthMm: number, areaMm2: number) {
  if (spec.mode === 'absolute') return { min: spec.min, max: spec.max };
  const milli = toMilli(spec.per100m2);
  if (milli === undefined) throw new RangeError('density has more than 3 fractional digits');
  // milli * widthMm * depthMm <= 100000 * 200000 * 200000 = 4e15, below the largest safe integer.
  const c = Math.floor((milli * widthMm * depthMm) / 100_000_000_000);
  const hardMin = HARD_COUNT_BOUNDS[category].min;
  const hardMax = hardMaxFor(category, areaMm2);
  const clamped = Math.min(hardMax ?? Number.MAX_SAFE_INTEGER, Math.max(hardMin, c));
  return { min: clamped, max: clamped };
}

/** Derived values of a valid config. Pure and integer-only. */
export function resolve(config: ArenaConfig, hasher: Hasher): ResolvedArena {
  const widthMm = mm(config.size.width);
  const depthMm = mm(config.size.depth);
  const areaMm2 = widthMm * depthMm;
  const geo = deriveGeometry(config);
  const tileMm = mm(config.ground.tileSize);
  const rc = config.reachabilityCell;
  const longest = Math.max(widthMm, depthMm);
  const spatialCellMm = Math.max(MIN_SPATIAL_CELL_MM, Math.floor((longest + 49_999) / 50_000) * 500);

  const counts = {} as Record<CountCategory, { min: number; max: number }>;
  for (const category of COUNT_CATEGORIES) {
    counts[category] = resolveCount(config.counts[category], category, widthMm, depthMm, areaMm2);
  }

  return Object.freeze({
    widthMm,
    depthMm,
    halfWidthMm: Math.floor(widthMm / 2),
    halfDepthMm: Math.floor(depthMm / 2),
    areaMm2,
    centerRadiusMm: geo.centerRadiusMm,
    corridorWidthMm: geo.corridorWidthMm,
    crossLinkRings: geo.crossLinkRings,
    ringOffsetsMm: Object.freeze([...geo.ringOffsetsMm]),
    boundaryHeightMm: mm(config.boundary.height),
    boundaryThicknessMm: mm(config.boundary.thickness),
    tileMm,
    tileColumns: ceilDiv(widthMm, tileMm),
    tileRows: ceilDiv(depthMm, tileMm),
    tintRangeMilli: mm(config.ground.tintRange),
    agentRadiusMm: mm(config.agentRadius),
    reachabilityCellMm: rc === 'auto' ? AUTO_REACHABILITY_CELL_MM : mm(rc),
    spatialCellMm,
    counts: Object.freeze(counts),
    triangleBudget: config.triangleBudget,
    glbSizeLimitBytes: config.glbSizeLimitBytes,
    configId: config.id,
    configHash: hashConfig(config, hasher),
  });
}
