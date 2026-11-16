import { z } from 'zod';
import type { ArenaConfig, ConfigDeps, ConfigError, ConfigResult } from '../../ports/arena-config.js';
import type { AssetKind } from '../registry/types.js';
import {
  COUNT_CATEGORIES,
  hardMaxFor,
  HARD_COUNT_BOUNDS,
  MAX_AGENT_RADIUS_MM,
  MAX_CORRIDOR_WIDTH_MM,
  MIN_AGENT_RADIUS_MM,
  MIN_CENTER_RADIUS_MM,
  MIN_CORRIDOR_WIDTH_MM,
  MIN_ENABLED_WALL_SHAPES,
} from './hard-bounds.js';
import { deriveGeometry } from './resolve.js';
import { toMilli } from './units.js';

// ---------------------------------------------------------------------------
// Structure (zod)
// ---------------------------------------------------------------------------

const num = z.number();
const autoOrNum = z.union([z.number(), z.literal('auto')]);
const strList = z.array(z.string());

const countSpec = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('absolute'), min: z.number().int(), max: z.number().int() }),
  z.strictObject({ mode: z.literal('density'), per100m2: num }),
]);

const themeSchema = z.strictObject({
  id: z.string(),
  ground: z.string(),
  boundary: z.string(),
  wallSegments: strList,
  bush: strList,
  tree: strList,
  rock: strList,
  plant: strList,
  barrel: strList,
  crate: strList,
});

export const arenaConfigStructure = z.strictObject({
  configVersion: z.number(),
  id: z.string(),
  size: z.strictObject({ width: num, depth: num }),
  boundary: z.strictObject({ height: num, thickness: num }),
  ground: z.strictObject({ tileSize: num, tintRange: num, variation: z.boolean() }),
  centerZone: z.strictObject({ radius: autoOrNum }),
  corridors: z.strictObject({
    width: autoOrNum,
    crossLinkRings: autoOrNum,
    zoneLayout: z.string(),
  }),
  agentRadius: num,
  reachabilityCell: autoOrNum,
  counts: z.strictObject({
    wallFormations: countSpec,
    wallShapes: strList,
    bushClusters: countSpec,
    trees: countSpec,
    rocks: countSpec,
    plants: countSpec,
    barrels: countSpec,
    crates: countSpec,
    coverGroups: countSpec,
  }),
  theme: themeSchema,
  triangleBudget: z.number().int(),
  glbSizeLimitBytes: z.number().int(),
  generation: z.strictObject({ maxAttempts: z.number().int() }),
});

function pathOf(segments: readonly PropertyKey[]): string {
  let out = '';
  for (const s of segments) {
    if (typeof s === 'number') out += `[${s}]`;
    else out += out === '' ? String(s) : `.${String(s)}`;
  }
  return out;
}

function structureErrors(input: unknown): ConfigError[] {
  const parsed = arenaConfigStructure.safeParse(input);
  if (parsed.success) return [];
  const errors: ConfigError[] = [];
  const visit = (issue: z.core.$ZodIssue, base: readonly PropertyKey[]): void => {
    const path = [...base, ...issue.path];
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) {
        errors.push({ code: 'unknown-field', path: pathOf([...path, key]), message: `unknown field "${key}"` });
      }
      return;
    }
    if (issue.code === 'invalid_union') {
      // Report a missing field once, otherwise surface the best nested issue.
      if (issue.errors.length === 0 || issue.errors.every((e) => e.every((i) => /received undefined/.test(i.message)))) {
        errors.push({ code: 'field-missing', path: pathOf(path), message: 'required field is missing' });
        return;
      }
      const first = issue.errors.find((e) => e.length > 0);
      if (first !== undefined) {
        for (const nested of first) visit(nested, path);
        return;
      }
    }
    const missing = issue.code === 'invalid_type' && /received undefined/.test(issue.message);
    errors.push({
      code: missing ? 'field-missing' : 'invalid-type',
      path: pathOf(path),
      message: missing ? 'required field is missing' : issue.message,
    });
  };
  for (const issue of parsed.error.issues) visit(issue, []);
  return errors;
}

// ---------------------------------------------------------------------------
// Semantic rules
// ---------------------------------------------------------------------------

const ID_PATTERN = /^[a-z0-9-]{1,64}$/;

interface ThemeCategory {
  readonly key: 'wallSegments' | 'bush' | 'tree' | 'rock' | 'plant' | 'barrel' | 'crate';
  readonly kind: AssetKind;
  readonly minModels: number;
}

const THEME_CATEGORIES: readonly ThemeCategory[] = [
  { key: 'wallSegments', kind: 'wall', minModels: 3 },
  { key: 'bush', kind: 'bush', minModels: 1 },
  { key: 'tree', kind: 'tree', minModels: 3 },
  { key: 'rock', kind: 'rock', minModels: 2 },
  { key: 'plant', kind: 'plant', minModels: 4 },
  { key: 'barrel', kind: 'barrel', minModels: 1 },
  { key: 'crate', kind: 'crate', minModels: 1 },
];

/** Runs the semantic rules on a structurally valid config, collecting every error. */
function semanticErrors(c: ArenaConfig, deps: ConfigDeps): ConfigError[] {
  const errors: ConfigError[] = [];
  const add = (code: string, path: string, message: string): void => {
    errors.push({ code, path, message });
  };

  /** Milli value of a decimal field, reporting decimal-precision when it has too many digits. */
  const milli = (value: number, path: string): number | undefined => {
    const m = toMilli(value);
    if (m === undefined) add('decimal-precision', path, 'at most 3 fractional digits are allowed');
    return m;
  };
  /** Range check on a milli value. */
  const range = (m: number | undefined, lo: number, hi: number, code: string, path: string, label: string): boolean => {
    if (m === undefined) return false;
    if (m < lo || m > hi) {
      add(code, path, `${label} must be between ${lo / 1000} and ${hi / 1000}`);
      return false;
    }
    return true;
  };

  if (c.configVersion !== 1) {
    add('unsupported-config-version', 'configVersion', `configVersion ${c.configVersion} is not supported, expected 1`);
  }
  if (!ID_PATTERN.test(c.id)) {
    add('invalid-id', 'id', 'id must be 1 to 64 characters of lowercase letters, digits and "-"');
  }

  // Size
  const widthMm = milli(c.size.width, 'size.width');
  const depthMm = milli(c.size.depth, 'size.depth');
  const widthOk = range(widthMm, 30_000, 200_000, 'size-out-of-range', 'size.width', 'width');
  const depthOk = range(depthMm, 30_000, 200_000, 'size-out-of-range', 'size.depth', 'depth');

  // Boundary
  range(milli(c.boundary.height, 'boundary.height'), 500, 1500, 'boundary-out-of-range', 'boundary.height', 'boundary height');
  range(milli(c.boundary.thickness, 'boundary.thickness'), 1000, 5000, 'boundary-out-of-range', 'boundary.thickness', 'boundary thickness');

  // Ground
  range(milli(c.ground.tileSize, 'ground.tileSize'), 5000, 20000, 'tile-size-out-of-range', 'ground.tileSize', 'tile size');
  range(milli(c.ground.tintRange, 'ground.tintRange'), 0, 1000, 'tint-range-out-of-range', 'ground.tintRange', 'tint range');

  // Agent radius, reachability cell
  range(milli(c.agentRadius, 'agentRadius'), MIN_AGENT_RADIUS_MM, MAX_AGENT_RADIUS_MM, 'agent-radius-out-of-range', 'agentRadius', 'agent radius');
  if (c.reachabilityCell !== 'auto') {
    range(milli(c.reachabilityCell, 'reachabilityCell'), 250, 1000, 'reachability-cell-out-of-range', 'reachabilityCell', 'reachability cell');
  }

  // Centre radius (needs the shorter side)
  let radiusOk = true;
  if (c.centerZone.radius !== 'auto') {
    const rMm = milli(c.centerZone.radius, 'centerZone.radius');
    radiusOk = rMm !== undefined;
    if (rMm !== undefined) {
      const shorter = widthOk && depthOk && widthMm !== undefined && depthMm !== undefined ? Math.min(widthMm, depthMm) : undefined;
      const hi = shorter === undefined ? Number.MAX_SAFE_INTEGER : Math.floor((shorter * 30) / 100);
      if (rMm < MIN_CENTER_RADIUS_MM || rMm > hi) {
        radiusOk = false;
        add(
          'centre-radius-out-of-range',
          'centerZone.radius',
          `centre radius must be at least 8 m and at most 30 percent of the shorter side`,
        );
      }
    }
  }

  // Corridors
  let widthCorridorOk = true;
  if (c.corridors.width !== 'auto') {
    const wMm = milli(c.corridors.width, 'corridors.width');
    widthCorridorOk = range(wMm, MIN_CORRIDOR_WIDTH_MM, MAX_CORRIDOR_WIDTH_MM, 'corridor-width-out-of-range', 'corridors.width', 'corridor width');
  }
  let ringsOk = true;
  if (c.corridors.crossLinkRings !== 'auto') {
    const n = c.corridors.crossLinkRings;
    if (!Number.isInteger(n) || n < 1 || n > 4) {
      ringsOk = false;
      add('cross-link-rings-out-of-range', 'corridors.crossLinkRings', 'cross-link rings must be an integer from 1 to 4');
    }
  }
  if (!deps.zoneLayouts.has(c.corridors.zoneLayout)) {
    add('unknown-zone-layout', 'corridors.zoneLayout', `zone layout "${c.corridors.zoneLayout}" is not registered`);
  }

  // layout-too-tight
  if (widthOk && depthOk && radiusOk && widthCorridorOk && ringsOk) {
    const geo = deriveGeometry(c);
    const halfMin = Math.floor(Math.min(widthMm ?? 0, depthMm ?? 0) / 2);
    if (8 * halfMin < 10 * (geo.centerRadiusMm + geo.corridorWidthMm)) {
      add('layout-too-tight', 'corridors', 'centre radius plus corridor width leaves no room for the cross-link rings');
    }
  }

  // Counts
  const areaMm2 = widthOk && depthOk && widthMm !== undefined && depthMm !== undefined ? widthMm * depthMm : undefined;
  for (const category of COUNT_CATEGORIES) {
    const spec = c.counts[category];
    const base = `counts.${category}`;
    if (spec.mode === 'density') {
      const m = milli(spec.per100m2, `${base}.per100m2`);
      if (m !== undefined && (m <= 0 || m > 100_000)) {
        add('density-out-of-range', `${base}.per100m2`, 'density must be above 0 and at most 100 per 100 m2');
      }
      continue;
    }
    if (spec.min > spec.max) {
      add('count-range-inverted', base, 'min must not be above max');
      continue;
    }
    const hardMin = HARD_COUNT_BOUNDS[category].min;
    if (spec.min < hardMin) add('count-below-hard-minimum', `${base}.min`, `at least ${hardMin} required`);
    if (spec.max < hardMin) add('count-below-hard-minimum', `${base}.max`, `at least ${hardMin} required`);
    const hardMax = areaMm2 === undefined ? undefined : hardMaxFor(category, areaMm2);
    if (hardMax !== undefined && spec.max > hardMax) {
      add('count-above-hard-maximum', `${base}.max`, `at most ${hardMax} allowed for this arena size`);
    }
    if (hardMax !== undefined && spec.min > hardMax) {
      add('count-above-hard-maximum', `${base}.min`, `at most ${hardMax} allowed for this arena size`);
    }
  }

  // Wall shapes
  const shapes = c.counts.wallShapes;
  shapes.forEach((id, i) => {
    if (!deps.wallShapes.has(id)) add('unknown-wall-shape', `counts.wallShapes[${i}]`, `wall shape "${id}" is not registered`);
  });
  if (new Set(shapes).size < MIN_ENABLED_WALL_SHAPES) {
    add('too-few-wall-shapes', 'counts.wallShapes', `at least ${MIN_ENABLED_WALL_SHAPES} distinct wall shapes must be enabled`);
  }

  // Theme
  if (c.theme.id.length < 1 || c.theme.id.length > 64) add('invalid-id', 'theme.id', 'theme id must be 1 to 64 characters');
  const checkAsset = (id: string, path: string, kind: AssetKind): boolean => {
    const entry = deps.registry.get(id);
    if (entry === undefined) {
      add('unknown-asset', path, `asset "${id}" is not in the asset registry`);
      return false;
    }
    if (!entry.placementKinds.includes(kind)) {
      add('asset-kind-mismatch', path, `asset "${id}" cannot be used as ${kind}`);
      return false;
    }
    return true;
  };
  checkAsset(c.theme.ground, 'theme.ground', 'ground');
  checkAsset(c.theme.boundary, 'theme.boundary', 'boundary');
  for (const cat of THEME_CATEGORIES) {
    const ids = c.theme[cat.key];
    ids.forEach((id, i) => {
      checkAsset(id, `theme.${cat.key}[${i}]`, cat.kind);
    });
    if (new Set(ids).size < cat.minModels) {
      add('theme-variety', `theme.${cat.key}`, `at least ${cat.minModels} distinct ${cat.kind} models are required`);
    }
  }
  // Wall segment ratio: longest at least twice the shortest.
  const lengths: number[] = [];
  for (const id of new Set(c.theme.wallSegments)) {
    const hint = deps.registry.get(id)?.footprintHint;
    if (hint?.type === 'rect') lengths.push(2 * hint.halfWMm);
  }
  if (lengths.length >= 2 && Math.max(...lengths) < 2 * Math.min(...lengths)) {
    add('wall-segment-ratio', 'theme.wallSegments', 'the longest wall segment must be at least 2 times the shortest');
  }

  // Budget and size limit
  if (c.triangleBudget < 10_000 || c.triangleBudget > 5_000_000) {
    add('budget-out-of-range', 'triangleBudget', 'triangle budget must be between 10000 and 5000000');
  }
  if (c.glbSizeLimitBytes < 1 || c.glbSizeLimitBytes > 536_870_912) {
    add('size-limit-out-of-range', 'glbSizeLimitBytes', 'GLB size limit must be between 1 and 536870912 bytes');
  }
  if (c.generation.maxAttempts < 1 || c.generation.maxAttempts > 100) {
    add('max-attempts-out-of-range', 'generation.maxAttempts', 'maxAttempts must be between 1 and 100');
  }

  return errors;
}

/** Zod structure, then semantic rules. Returns the typed config or the complete error list. */
export function validateConfig(input: unknown, deps: ConfigDeps): ConfigResult<ArenaConfig> {
  const structural = structureErrors(input);
  if (structural.length > 0) return { ok: false, errors: structural };
  const config = input as ArenaConfig;
  const errors = semanticErrors(config, deps);
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: config };
}

/** Parses JSON text, then validates. */
export function parseConfig(json: string, deps: ConfigDeps): ConfigResult<ArenaConfig> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch (e) {
    return { ok: false, errors: [{ code: 'invalid-json', path: '', message: e instanceof Error ? e.message : 'invalid JSON' }] };
  }
  return validateConfig(raw, deps);
}
