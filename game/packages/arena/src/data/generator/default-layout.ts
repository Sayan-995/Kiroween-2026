import { SHOWDOWN_60, createNobleHasher } from "../config/index.js";
import { createLayoutPrinter } from "../layout/index.js";
import { createAssetRegistry } from "../registry/registry.js";
import { createLayoutSchema } from "../schema/layout-schema.js";
import { createGenerator } from "./generator.js";
import { createDefaultWallShapeRegistry } from "./wall-shapes/index.js";
import { createDefaultZoneLayoutRegistry } from "./zone-layouts/index.js";
import type { Seed } from "./types.js";

/**
 * The documented default Seed. The shipped `data/default-layout.json` is the Layout the Generator
 * produces from this Seed and the `showdown-60` preset. Changing it, the preset, the Generator or
 * the Layout format means regenerating the file with `pnpm --filter @showdown/arena generate:default`.
 */
export const DEFAULT_SEED: Seed = 20261031;

/**
 * Generates the default Layout from `DEFAULT_SEED` and the `showdown-60` preset and prints it with
 * the canonical printer. Builds its own registries and Generator on every call, so it holds no state.
 */
export function generateDefaultLayoutText(): string {
  const hasher = createNobleHasher();
  const registry = createAssetRegistry();
  const generator = createGenerator({
    registry,
    hasher,
    layoutSchema: createLayoutSchema({ registry, hasher }),
    wallShapes: createDefaultWallShapeRegistry(),
    zoneLayouts: createDefaultZoneLayoutRegistry(),
  });
  const result = generator.generate(DEFAULT_SEED, SHOWDOWN_60);
  if (!result.ok) {
    throw new Error(`default Layout generation failed: ${JSON.stringify(result.errors)}`);
  }
  return createLayoutPrinter().print(result.value);
}
