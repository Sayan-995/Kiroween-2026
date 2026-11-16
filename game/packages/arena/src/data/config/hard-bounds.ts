import { ceilDiv } from './units.js';

export type CountCategory =
  | 'wallFormations'
  | 'bushClusters'
  | 'trees'
  | 'rocks'
  | 'plants'
  | 'barrels'
  | 'crates'
  | 'coverGroups';

export interface CountBound {
  readonly min: number;
  /** Maximum per 3600 m2 of arena area, rounded up after scaling. Undefined means no upper limit. */
  readonly maxPer3600m2?: number;
}

/** Hard_Bounds shared by the ArenaConfig schema and the Layout_Schema. */
export const HARD_COUNT_BOUNDS: Readonly<Record<CountCategory, CountBound>> = Object.freeze({
  wallFormations: Object.freeze({ min: 3, maxPer3600m2: 40 }),
  bushClusters: Object.freeze({ min: 3, maxPer3600m2: 12 }),
  trees: Object.freeze({ min: 10, maxPer3600m2: 200 }),
  rocks: Object.freeze({ min: 2, maxPer3600m2: 150 }),
  plants: Object.freeze({ min: 4, maxPer3600m2: 500 }),
  barrels: Object.freeze({ min: 2 }),
  crates: Object.freeze({ min: 2 }),
  coverGroups: Object.freeze({ min: 2 }),
});

export const COUNT_CATEGORIES: readonly CountCategory[] = Object.freeze([
  'wallFormations',
  'bushClusters',
  'trees',
  'rocks',
  'plants',
  'barrels',
  'crates',
  'coverGroups',
]);

export const MIN_ENABLED_WALL_SHAPES = 3;
export const MIN_CENTER_RADIUS_MM = 8000;
export const MIN_CORRIDOR_WIDTH_MM = 2000;
export const MAX_CORRIDOR_WIDTH_MM = 12000;
export const MIN_AGENT_RADIUS_MM = 250;
export const MAX_AGENT_RADIUS_MM = 1000;

const MM2_PER_3600_M2 = 3_600_000_000;

/** Upper limit for a category at the given area (mm2), or undefined if it has none. */
export function hardMaxFor(category: CountCategory, areaMm2: number): number | undefined {
  const per = HARD_COUNT_BOUNDS[category].maxPer3600m2;
  if (per === undefined) return undefined;
  return ceilDiv(per * areaMm2, MM2_PER_3600_M2);
}
