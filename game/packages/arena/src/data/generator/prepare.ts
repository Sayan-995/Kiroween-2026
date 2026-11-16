import { DEFAULT_PRESET, resolve, validateConfig, type ResolvedArena } from "../config/index.js";
import type { ArenaConfig, ConfigDeps, ConfigError } from "../../ports/arena-config.js";
import type { Hasher } from "../../ports/hasher.js";
import type { Result } from "../layout/result.js";
import type { AssetRegistry } from "../registry/types.js";
import type { WallShapeRegistry, ZoneLayoutRegistry } from "./registries/index.js";
import type { GenerationError } from "./types.js";

export interface PreparedArena {
  readonly config: ArenaConfig;
  readonly arena: ResolvedArena;
}

/** Ids that the injected registries contain, as the ArenaConfig schema expects them. */
export function configDepsFor(
  registry: AssetRegistry,
  wallShapes: WallShapeRegistry,
  zoneLayouts: ZoneLayoutRegistry,
): ConfigDeps {
  return {
    registry,
    wallShapes: new Set(wallShapes.ids()),
    zoneLayouts: new Set(zoneLayouts.ids()),
  };
}

/**
 * Footprints are stored as a centre and half sizes in whole millimetres, so the arena sides, the tile
 * size and the boundary thickness must be even numbers of millimetres for ground tiles and boundary
 * boxes to be exact. Returns the offending values, if any.
 */
export function oddGeometry(arena: ResolvedArena): readonly string[] {
  const values: readonly (readonly [string, number])[] = [
    ["width", arena.widthMm],
    ["depth", arena.depthMm],
    ["tile size", arena.tileMm],
    ["boundary thickness", arena.boundaryThicknessMm],
  ];
  return values.filter(([, v]) => v % 2 !== 0).map(([name, v]) => `${name} ${v} mm`);
}

/**
 * Validate the config through the ArenaConfig schema and resolve it. An invalid config returns the
 * complete error list and nothing is built. With no config the `showdown-60` preset is used.
 */
export function prepareArena(
  config: ArenaConfig | undefined,
  deps: ConfigDeps,
  hasher: Hasher,
): Result<PreparedArena, GenerationError | ConfigError> {
  const checked = validateConfig(config ?? DEFAULT_PRESET, deps);
  if (!checked.ok) return { ok: false, errors: checked.errors };
  const arena = resolve(checked.value, hasher);
  const odd = oddGeometry(arena);
  if (odd.length > 0) {
    return {
      ok: false,
      errors: [
        {
          code: "unrepresentable-geometry",
          message: `ground and boundary footprints need even millimetre values, got ${odd.join(", ")}`,
        },
      ],
    };
  }
  return { ok: true, value: { config: checked.value, arena } };
}
