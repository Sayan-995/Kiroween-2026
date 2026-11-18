import { err, ok } from '@game2/contracts';
import type { Result, Vec3 } from '@game2/contracts';

/**
 * A few fixed views of the map that the debug panel can jump to, so a frame-rate or cost figure can be taken
 * on the same view before and after a change. The numbers (angles, search sizes) come from `config/test-route.json`;
 * the positions are found on the loaded map, so they are always on valid ground.
 */
export type SpotKind = 'spawn' | 'forest' | 'water' | 'overview';

const KINDS: readonly SpotKind[] = ['spawn', 'forest', 'water', 'overview'];

export interface SpotConfig {
  readonly id: string;
  readonly kind: SpotKind;
  readonly yawDeg: number;
  readonly pitchDeg: number;
}

export interface TestRouteConfig {
  readonly forest: { readonly clusterRadiusMeters: number; readonly clearanceMeters: number; readonly searchRadiusMeters: number };
  readonly water: { readonly scanStepMeters: number; readonly ringRadiiMeters: readonly number[]; readonly ringSamples: number };
  /** Distance from the camera to the map centre for the view over the whole map. */
  readonly overview: { readonly distanceMeters: number };
  readonly spots: readonly SpotConfig[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads the config file. Unknown keys and out-of-range numbers are reported, not ignored. */
export function parseTestRoute(raw: unknown): Result<TestRouteConfig, readonly string[]> {
  const errors: string[] = [];
  const root = isRecord(raw) ? raw : {};
  if (!isRecord(raw)) errors.push('the file must hold an object');
  if (root['formatVersion'] !== 1) errors.push('formatVersion must be 1');
  const section = (name: string): Record<string, unknown> => {
    const value = root[name];
    if (isRecord(value)) return value;
    errors.push(`${name} must be an object`);
    return {};
  };
  const positive = (where: Record<string, unknown>, label: string, key: string, integer = false): number => {
    const value = where[key];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0 && (!integer || Number.isInteger(value))) return value;
    errors.push(`${label}.${key} must be a positive ${integer ? 'integer' : 'number'}`);
    return 1;
  };
  const forest = section('forest');
  const water = section('water');
  const overview = section('overview');
  const radii = water['ringRadiiMeters'];
  const ringRadii = Array.isArray(radii) && radii.length > 0 && radii.every((r) => typeof r === 'number' && Number.isFinite(r) && r > 0) ? (radii as number[]) : [];
  if (ringRadii.length === 0) errors.push('water.ringRadiiMeters must be a list of positive numbers');
  const spots: SpotConfig[] = [];
  const list = root['spots'];
  if (!Array.isArray(list) || list.length === 0) errors.push('spots must be a list with at least one spot');
  else {
    list.forEach((entry: unknown, i) => {
      const spot = isRecord(entry) ? entry : {};
      const { id, kind, yawDeg, pitchDeg } = spot;
      if (typeof id !== 'string' || id === '') errors.push(`spots[${i}].id must be a text`);
      else if (spots.some((s) => s.id === id)) errors.push(`spots[${i}].id "${id}" is used twice`);
      if (typeof kind !== 'string' || !KINDS.includes(kind as SpotKind)) errors.push(`spots[${i}].kind must be one of ${KINDS.join(', ')}`);
      if (typeof yawDeg !== 'number' || !Number.isFinite(yawDeg)) errors.push(`spots[${i}].yawDeg must be a number`);
      if (typeof pitchDeg !== 'number' || !Number.isFinite(pitchDeg) || Math.abs(pitchDeg) > 89) errors.push(`spots[${i}].pitchDeg must be between -89 and 89`);
      if (typeof id === 'string' && typeof kind === 'string' && typeof yawDeg === 'number' && typeof pitchDeg === 'number') {
        spots.push({ id, kind: kind as SpotKind, yawDeg, pitchDeg });
      }
    });
  }
  const config: TestRouteConfig = {
    forest: {
      clusterRadiusMeters: positive(forest, 'forest', 'clusterRadiusMeters'),
      clearanceMeters: positive(forest, 'forest', 'clearanceMeters'),
      searchRadiusMeters: positive(forest, 'forest', 'searchRadiusMeters'),
    },
    water: { scanStepMeters: positive(water, 'water', 'scanStepMeters'), ringRadiiMeters: ringRadii, ringSamples: positive(water, 'water', 'ringSamples', true) },
    overview: { distanceMeters: positive(overview, 'overview', 'distanceMeters') },
    spots,
  };
  return errors.length > 0 ? err(errors) : ok(config);
}

/** What the route needs to know about the loaded map. Injected, so the search can be tested without a renderer. */
export interface RouteTerrain {
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
  /** Where the feet stand at (x, z), or undefined when there is no ground or the body would not fit. */
  feetAt(x: number, z: number): Vec3 | undefined;
  /** False under buildings, roads, trunks and cliffs. */
  isClear(x: number, z: number): boolean;
  /** True in the sea or another large water body. */
  inLargeWater(x: number, z: number): boolean;
  readonly treeSites: readonly { readonly x: number; readonly z: number }[];
}

export interface TestSpot {
  readonly id: string;
  readonly feet: Vec3;
  /** Radians. Yaw 0 looks along -Z. */
  readonly yaw: number;
  /** Radians. Positive looks up. */
  readonly pitch: number;
  /** Where the camera sits when it is not at the eyes of the character (the view over the map). */
  readonly eye: Vec3 | undefined;
  /** What was picked and where, for the log. */
  readonly note: string;
}

export interface ResolvedRoute {
  readonly spots: readonly TestSpot[];
  /** Spots that could not be placed, with the reason. */
  readonly problems: readonly string[];
}

const DEG_TO_RAD = Math.PI / 180;

/** The nearest standing place to (x, z) that is clear, searched in square rings of 1 m. */
function nearestStanding(terrain: RouteTerrain, x: number, z: number, radius: number): Vec3 | undefined {
  const rings = Math.ceil(radius);
  for (let k = 0; k <= rings; k += 1) {
    for (let dx = -k; dx <= k; dx += 1) {
      for (let dz = -k; dz <= k; dz += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== k) continue;
        if (!terrain.isClear(x + dx, z + dz)) continue;
        const feet = terrain.feetAt(x + dx, z + dz);
        if (feet !== undefined) return feet;
      }
    }
  }
  return undefined;
}

/** The tree with the most other trees within `radius`, or undefined when there are no trees. */
function densestTree(sites: RouteTerrain['treeSites'], radius: number): { x: number; z: number; count: number } | undefined {
  const cell = (v: number): number => Math.floor(v / radius);
  const key = (ix: number, iz: number): string => `${ix},${iz}`;
  const buckets = new Map<string, number[]>();
  sites.forEach((site, i) => {
    const k = key(cell(site.x), cell(site.z));
    const bucket = buckets.get(k);
    if (bucket === undefined) buckets.set(k, [i]);
    else bucket.push(i);
  });
  let best: { x: number; z: number; count: number } | undefined;
  for (const site of sites) {
    let count = 0;
    for (let ix = cell(site.x) - 1; ix <= cell(site.x) + 1; ix += 1) {
      for (let iz = cell(site.z) - 1; iz <= cell(site.z) + 1; iz += 1) {
        for (const j of buckets.get(key(ix, iz)) ?? []) {
          const other = sites[j];
          if (other !== undefined && Math.hypot(other.x - site.x, other.z - site.z) <= radius) count += 1;
        }
      }
    }
    if (best === undefined || count > best.count) best = { x: site.x, z: site.z, count };
  }
  return best;
}

/** The spot of large water whose surroundings (at several distances and in several directions) are the most water. */
function openestWater(terrain: RouteTerrain, config: TestRouteConfig['water']): { feet: Vec3; share: number } | undefined {
  const { bounds } = terrain;
  const probes = config.ringRadiiMeters.length * config.ringSamples;
  let best: { feet: Vec3; share: number } | undefined;
  for (let x = bounds.minX; x <= bounds.maxX; x += config.scanStepMeters) {
    for (let z = bounds.minZ; z <= bounds.maxZ; z += config.scanStepMeters) {
      if (!terrain.inLargeWater(x, z) || !terrain.isClear(x, z)) continue;
      let wet = 0;
      for (const radius of config.ringRadiiMeters) {
        for (let s = 0; s < config.ringSamples; s += 1) {
          const angle = (s / config.ringSamples) * 2 * Math.PI;
          if (terrain.inLargeWater(x + Math.cos(angle) * radius, z + Math.sin(angle) * radius)) wet += 1;
        }
      }
      const share = wet / probes;
      if (best !== undefined && share <= best.share) continue;
      const feet = terrain.feetAt(x, z);
      if (feet !== undefined) best = { feet, share };
    }
  }
  return best;
}

/** Finds the position of every configured spot on the loaded map. The same map and config always give the same spots. */
export function resolveTestSpots(config: TestRouteConfig, terrain: RouteTerrain, spawn: { readonly x: number; readonly z: number }): ResolvedRoute {
  const spots: TestSpot[] = [];
  const problems: string[] = [];
  const fmt = (feet: Vec3): string => `${feet.x.toFixed(1)}, ${feet.y.toFixed(1)}, ${feet.z.toFixed(1)}`;
  for (const spec of config.spots) {
    const yaw = spec.yawDeg * DEG_TO_RAD;
    const pitch = spec.pitchDeg * DEG_TO_RAD;
    let feet: Vec3 | undefined;
    let eye: Vec3 | undefined;
    let note = '';
    if (spec.kind === 'spawn') {
      feet = terrain.feetAt(spawn.x, spawn.z);
      note = 'the spawn point';
    } else if (spec.kind === 'forest') {
      const tree = densestTree(terrain.treeSites, config.forest.clusterRadiusMeters);
      if (tree !== undefined) {
        feet = nearestStanding(terrain, tree.x, tree.z, config.forest.searchRadiusMeters);
        note = `${tree.count} trees within ${config.forest.clusterRadiusMeters} m`;
      }
    } else if (spec.kind === 'water') {
      const found = openestWater(terrain, config.water);
      if (found !== undefined) {
        feet = found.feet;
        note = `${Math.round(found.share * 100)}% of the surroundings are water`;
      }
    } else {
      const { bounds } = terrain;
      feet = nearestStanding(terrain, (bounds.minX + bounds.maxX) / 2, (bounds.minZ + bounds.maxZ) / 2, 40);
      if (feet !== undefined) {
        // The camera looks at the point under the map centre from `distance` metres back along the view direction.
        const cosPitch = Math.cos(pitch);
        const distance = config.overview.distanceMeters;
        eye = { x: feet.x + Math.sin(yaw) * cosPitch * distance, y: feet.y - Math.sin(pitch) * distance, z: feet.z + Math.cos(yaw) * cosPitch * distance };
        note = `camera ${distance} m from the map centre`;
      }
    }
    if (feet === undefined) {
      problems.push(`Test spot "${spec.id}" (${spec.kind}) could not be placed on this map`);
      continue;
    }
    spots.push({ id: spec.id, feet, yaw, pitch, eye, note: `${note}, feet ${fmt(feet)}` });
  }
  return { spots, problems };
}

export interface TestRoute {
  readonly spots: readonly TestSpot[];
  /** The spot jumped to last, until the player moves away or calls `release`. */
  readonly current: TestSpot | undefined;
  /** Camera position of the current spot when it is not at the eyes. */
  readonly eye: Vec3 | undefined;
  /** One line for the debug panel. Built once per spot, so reading it allocates nothing. */
  readonly label: string;
  /** Jumps to the next spot, and from the last one to the first. */
  next(): void;
  /** Gives the view back to the player. */
  release(): void;
}

/** Steps through the spots. `apply` moves the player and the view; it is injected so this holds no game state. */
export function createTestRoute(spots: readonly TestSpot[], apply: (spot: TestSpot) => void): TestRoute {
  let index = -1;
  const labels = spots.map((spot, i) => `test spot ${i + 1}/${spots.length}: ${spot.id} (${spot.note})   F9 next`);
  const idle = spots.length === 0 ? 'test route: no spot could be placed' : `test route: ${spots.length} spots   F9 jump to the first`;
  return {
    spots,
    get current(): TestSpot | undefined {
      return spots[index];
    },
    get eye(): Vec3 | undefined {
      return spots[index]?.eye;
    },
    get label(): string {
      return labels[index] ?? idle;
    },
    next(): void {
      if (spots.length === 0) return;
      index = (index + 1) % spots.length;
      const spot = spots[index];
      if (spot !== undefined) apply(spot);
    },
    release(): void {
      index = -1;
    },
  };
}
