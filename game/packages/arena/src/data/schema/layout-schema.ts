import type { ArenaConfig } from "../../ports/arena-config.js";
import type { Hasher } from "../../ports/hasher.js";
import { COUNT_CATEGORIES, HARD_COUNT_BOUNDS, hardMaxFor, type CountCategory } from "../config/hard-bounds.js";
import { PRESETS, SHOWDOWN_60 } from "../config/presets.js";
import { resolve, type ResolvedArena } from "../config/resolve.js";
import { createSpatialIndex, type SpatialIndex } from "../footprint/spatial-index.js";
import { createLayoutParser } from "../layout/parser.js";
import type { Result, ValidationError } from "../layout/result.js";
import type { Layout } from "../layout/types.js";
import type { AssetRegistry } from "../registry/types.js";
import {
  createRuleRegistry,
  runRules,
  type LayoutRule,
  type RuleContext,
  type RuleRegistryOptions,
} from "./rule-registry.js";
import { blockingFootprints, type BlockingFootprint } from "./rules/blocking-footprints.js";
import { coreRules1to5 } from "./rules/rules-1-5.js";
import { createBushRule, createCoverRule, createNatureRule, createWallRule } from "./rules/rules-6-9.js";
import { createRules10to14 } from "./rules/rules-10-14.js";

export interface LayoutSchemaOptions {
  readonly registry: AssetRegistry;
  readonly hasher: Hasher;
  /** Used to find the config of a Layout from its header hash when no config is passed. Defaults to the shipped presets. */
  readonly presets?: readonly ArenaConfig[];
  /** Appended after the built-in rules. */
  readonly extraRules?: RuleRegistryOptions["extraRules"];
  /** Replace a built-in rule by id, except the core rules. */
  readonly replaceRules?: RuleRegistryOptions["replaceRules"];
}

export interface LayoutSchemaApi {
  /**
   * Structural parse, then the whole rule chain. Returns a complete typed Layout or the full error list.
   * `config` is the ArenaConfig that produced the Layout. When omitted, the header config hash is looked up among
   * the presets, and only the Hard_Bounds apply if no preset matches.
   */
  parse(json: string, config?: ArenaConfig): Result<Layout, ValidationError>;
  /** Runs the whole rule chain on a typed Layout and returns every error. */
  validate(layout: Layout, config?: ArenaConfig): readonly ValidationError[];
}

/** The 14 built-in rules in chain order: 1 to 5, 6 to 9, 10 to 14. */
export function createBuiltInRules(): readonly LayoutRule[] {
  return Object.freeze([
    ...coreRules1to5,
    createWallRule(),
    createBushRule(),
    createNatureRule(),
    createCoverRule(),
    ...createRules10to14(),
  ]);
}

const fail = (code: string, path: string, message: string): ValidationError => ({ code, path, message });

/** Arena limits from the Hard_Bounds alone, sized from the Layout header. Used when no config is known. */
function hardBoundsArena(layout: Layout, hasher: Hasher): ResolvedArena {
  const header = layout.header as Partial<Layout["header"]> | undefined;
  const widthMm = header?.arenaSize?.width;
  const depthMm = header?.arenaSize?.depth;
  const valid = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0;
  const width = valid(widthMm) ? widthMm : SHOWDOWN_60.size.width * 1000;
  const depth = valid(depthMm) ? depthMm : SHOWDOWN_60.size.depth * 1000;
  const centerZone = header?.zones?.find((z) => z.name === "center");
  const centerRadius = centerZone?.shape.type === "circle" ? centerZone.shape.r : undefined;
  const pathWidth = header?.pathways?.[0]?.width;

  const base = resolve(
    {
      ...SHOWDOWN_60,
      size: { width: width / 1000, depth: depth / 1000 },
      ...(centerRadius !== undefined ? { centerZone: { radius: centerRadius / 1000 } } : {}),
    },
    hasher,
  );
  const counts = {} as Record<CountCategory, { min: number; max: number }>;
  for (const category of COUNT_CATEGORIES) {
    counts[category] = {
      min: HARD_COUNT_BOUNDS[category].min,
      max: hardMaxFor(category, base.areaMm2) ?? Number.MAX_SAFE_INTEGER,
    };
  }
  return Object.freeze({
    ...base,
    counts: Object.freeze(counts),
    crossLinkRings: 0,
    ringOffsetsMm: Object.freeze([] as number[]),
    ...(typeof pathWidth === "number" && pathWidth > 0 ? { corridorWidthMm: pathWidth } : {}),
    // The header is the only source of the id and hash here, so the header rule checks the rest.
    configId: header?.config?.id ?? base.configId,
    configHash: header?.config?.hash ?? base.configHash,
  });
}

/** Rule context whose spatial index is built on first use, so rules that do not need it pay nothing. */
function createContext(layout: Layout, arena: ResolvedArena, registry: AssetRegistry): RuleContext {
  let index: SpatialIndex<BlockingFootprint> | undefined;
  return {
    layout,
    arena,
    registry,
    get index(): SpatialIndex {
      if (index === undefined) {
        index = createSpatialIndex<BlockingFootprint>({
          cellMm: arena.spatialCellMm,
          halfWidthMm: arena.halfWidthMm,
          halfDepthMm: arena.halfDepthMm,
        });
        for (const f of blockingFootprints(layout)) index.insert(f);
      }
      return index;
    },
  };
}

/** Rule chain over the parser. Holds only immutable data, so calls cannot affect each other. */
export function createLayoutSchema(options: LayoutSchemaOptions): LayoutSchemaApi {
  const { registry, hasher } = options;
  const presets = options.presets ?? PRESETS;
  const rules = createRuleRegistry(createBuiltInRules(), {
    ...(options.extraRules !== undefined ? { extraRules: options.extraRules } : {}),
    ...(options.replaceRules !== undefined ? { replaceRules: options.replaceRules } : {}),
  });
  const parser = createLayoutParser();

  const presetArenas = new Map<string, ResolvedArena>();
  for (const preset of presets) {
    const arena = resolve(preset, hasher);
    presetArenas.set(arena.configHash, arena);
  }

  function arenaFor(layout: Layout, config: ArenaConfig | undefined): ResolvedArena | ValidationError {
    if (config !== undefined) {
      try {
        return resolve(config, hasher);
      } catch (error) {
        return fail("invalid-config", "config", error instanceof Error ? error.message : "config cannot be resolved");
      }
    }
    const hash = (layout.header as Partial<Layout["header"]> | undefined)?.config?.hash;
    const preset = hash === undefined ? undefined : presetArenas.get(hash);
    return preset ?? hardBoundsArena(layout, hasher);
  }

  function validate(layout: Layout, config?: ArenaConfig): readonly ValidationError[] {
    const arena = arenaFor(layout, config);
    if ("code" in arena) return [arena];
    const ctx = createContext(layout, arena, registry);
    const errors: ValidationError[] = [];
    for (const rule of rules) {
      try {
        errors.push(...runRules([rule], ctx));
      } catch (error) {
        errors.push(
          fail("rule-failed", "", `rule '${rule.id}' could not run: ${error instanceof Error ? error.message : String(error)}`),
        );
      }
    }
    return errors;
  }

  return {
    validate,
    parse(json: string, config?: ArenaConfig): Result<Layout, ValidationError> {
      const parsed = parser.parse(json);
      if (!parsed.ok) return parsed;
      const errors = validate(parsed.value, config);
      return errors.length === 0 ? parsed : { ok: false, errors };
    },
  };
}
