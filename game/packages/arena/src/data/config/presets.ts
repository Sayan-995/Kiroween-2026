import type { ArenaConfig, CountSpec, ThemeConfig } from '../../ports/arena-config.js';

export const DEFAULT_ZONE_LAYOUT_ID = 'center-arms-diamond';
export const DEFAULT_WALL_SHAPE_IDS: readonly string[] = Object.freeze(['straight', 'L', 'U', 'cross', 'ring-opening']);

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const abs = (min: number, max: number): CountSpec => ({ mode: 'absolute', min, max });
const dens = (per100m2: number): CountSpec => ({ mode: 'density', per100m2 });

export const DEFAULT_THEME: ThemeConfig = deepFreeze({
  id: 'kenney-nature',
  ground: 'terrain/ground-tile',
  boundary: 'terrain/boundary',
  wallSegments: ['terrain/wall-seg-1', 'terrain/wall-seg-2', 'terrain/wall-seg-4'],
  bush: ['nature/Bush_Common', 'nature/Bush_Common_Flowers'],
  tree: [
    'nature/CommonTree_1',
    'nature/Pine_1',
    'nature/TwistedTree_1',
    'nature/DeadTree_1',
    'kenney/tree',
    'kenney/tree-pine',
    'kenney/tree-pine-small',
  ],
  rock: ['nature/Rock_Medium_1', 'nature/Rock_Medium_2', 'nature/Rock_Medium_3', 'kenney/rocks'],
  plant: [
    'nature/Clover_1',
    'nature/Flower_3_Single',
    'nature/Grass_Common_Short',
    'nature/Mushroom_Common',
    'nature/Plant_1',
    'kenney/flowers',
  ],
  barrel: ['kenney/barrel'],
  crate: ['kenney/crate', 'kenney/crate-strong'],
});

export const SHOWDOWN_60: ArenaConfig = deepFreeze({
  configVersion: 1,
  id: 'showdown-60',
  size: { width: 60, depth: 60 },
  boundary: { height: 1, thickness: 2 },
  ground: { tileSize: 10, tintRange: 0.1, variation: true },
  centerZone: { radius: 'auto' },
  corridors: { width: 'auto', crossLinkRings: 'auto', zoneLayout: DEFAULT_ZONE_LAYOUT_ID },
  agentRadius: 0.5,
  reachabilityCell: 'auto',
  counts: {
    wallFormations: abs(10, 14),
    wallShapes: [...DEFAULT_WALL_SHAPE_IDS],
    bushClusters: abs(8, 8),
    trees: abs(24, 24),
    rocks: abs(14, 14),
    plants: abs(80, 80),
    barrels: abs(12, 12),
    crates: abs(12, 12),
    coverGroups: abs(4, 4),
  },
  theme: DEFAULT_THEME,
  triangleBudget: 250_000,
  glbSizeLimitBytes: 41_943_040,
  generation: { maxAttempts: 20 },
});

export const SMALL_40: ArenaConfig = deepFreeze({
  ...SHOWDOWN_60,
  id: 'small-40',
  size: { width: 40, depth: 40 },
  counts: {
    wallFormations: dens(0.4),
    wallShapes: [...DEFAULT_WALL_SHAPE_IDS],
    bushClusters: dens(0.35),
    trees: dens(1),
    rocks: dens(0.6),
    plants: dens(2.5),
    barrels: dens(0.6),
    crates: dens(0.6),
    coverGroups: dens(0.25),
  },
});

export const LARGE_100: ArenaConfig = deepFreeze({
  ...SHOWDOWN_60,
  id: 'large-100',
  size: { width: 100, depth: 100 },
  counts: {
    wallFormations: dens(0.25),
    wallShapes: [...DEFAULT_WALL_SHAPE_IDS],
    bushClusters: dens(0.12),
    trees: dens(0.45),
    rocks: dens(0.25),
    plants: dens(1.2),
    barrels: dens(0.2),
    crates: dens(0.2),
    coverGroups: dens(0.1),
  },
  triangleBudget: 500_000,
  glbSizeLimitBytes: 52_428_800,
});

export const PRESETS: readonly ArenaConfig[] = Object.freeze([SHOWDOWN_60, SMALL_40, LARGE_100]);

/** The preset used when the caller passes no config. */
export const DEFAULT_PRESET: ArenaConfig = SHOWDOWN_60;
