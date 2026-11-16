import type { ArenaConfig, ConfigError } from "../../ports/arena-config.js";
import type { Hasher } from "../../ports/hasher.js";
import type { Layout } from "../layout/index.js";
import type { Result, ValidationError } from "../layout/result.js";
import type { AssetRegistry } from "../registry/types.js";
import type { WallShapeRegistry, ZoneLayoutRegistry } from "./registries/index.js";

/** Integer from 0 to 4294967295. */
export type Seed = number;

export const MIN_SEED = 0;
export const MAX_SEED = 4294967295;

export type GenerationErrorCode =
  | "invalid-seed"
  | "unrepresentable-geometry"
  | "unknown-zone-layout"
  | "validation-failed"
  | "budget-exceeded"
  | "attempts-exhausted";

/** Why the Generator produced no Layout. */
export interface GenerationError {
  readonly code: GenerationErrorCode;
  readonly message: string;
  /** Zero-based attempt number, when the error belongs to one attempt. */
  readonly attempt?: number;
  /** Rule errors of the last failed attempt. */
  readonly errors?: readonly ValidationError[];
}

/**
 * The part of the Layout_Schema the Generator needs: run the whole rule chain on a Layout against
 * the config that produced it and return every error.
 */
export interface LayoutValidator {
  validate(layout: Layout, config?: ArenaConfig): readonly ValidationError[];
}

export interface GeneratorOptions {
  readonly registry: AssetRegistry;
  readonly hasher: Hasher;
  readonly layoutSchema: LayoutValidator;
  readonly wallShapes: WallShapeRegistry;
  readonly zoneLayouts: ZoneLayoutRegistry;
}

export interface Generator {
  /** Default config is the `showdown-60` preset. */
  generate(seed: Seed, config?: ArenaConfig): Result<Layout, GenerationError | ConfigError>;
}
