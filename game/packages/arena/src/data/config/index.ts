import type { ArenaConfig, ConfigDeps, ConfigResult } from '../../ports/arena-config.js';
import type { Hasher } from '../../ports/hasher.js';
import { createAssetRegistry } from '../registry/registry.js';
import { DEFAULT_WALL_SHAPE_IDS, DEFAULT_ZONE_LAYOUT_ID } from './presets.js';
import { hashConfig, printConfig } from './print.js';
import { resolve, type ResolvedArena } from './resolve.js';
import { parseConfig, validateConfig } from './schema.js';

export interface ArenaConfigApi {
  parse(json: string, deps: ConfigDeps): ConfigResult<ArenaConfig>;
  validate(config: unknown, deps: ConfigDeps): ConfigResult<ArenaConfig>;
  resolve(config: ArenaConfig, hasher: Hasher): ResolvedArena;
  print(config: ArenaConfig): string;
  hash(config: ArenaConfig, hasher: Hasher): string;
}

/** Factory for the config operations. Holds no state. */
export function createArenaConfigApi(): ArenaConfigApi {
  return {
    parse: parseConfig,
    validate: validateConfig,
    resolve,
    print: printConfig,
    hash: hashConfig,
  };
}

/** Deps with the shipped registry, the five built-in wall shapes and the default zone layout. */
export function createDefaultConfigDeps(): ConfigDeps {
  return {
    registry: createAssetRegistry(),
    wallShapes: new Set(DEFAULT_WALL_SHAPE_IDS),
    zoneLayouts: new Set([DEFAULT_ZONE_LAYOUT_ID]),
  };
}

export { parseConfig, validateConfig, arenaConfigStructure } from './schema.js';
export { resolve, deriveGeometry, type ResolvedArena, type DerivedGeometry } from './resolve.js';
export { printConfig, hashConfig } from './print.js';
export { createNobleHasher } from './noble-hasher.js';
export {
  DEFAULT_PRESET,
  DEFAULT_THEME,
  DEFAULT_WALL_SHAPE_IDS,
  DEFAULT_ZONE_LAYOUT_ID,
  LARGE_100,
  PRESETS,
  SHOWDOWN_60,
  SMALL_40,
} from './presets.js';
export {
  COUNT_CATEGORIES,
  HARD_COUNT_BOUNDS,
  hardMaxFor,
  type CountBound,
  type CountCategory,
} from './hard-bounds.js';
