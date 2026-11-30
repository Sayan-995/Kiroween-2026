import { err, ok } from '@game2/contracts';
import type { Result } from '@game2/contracts';
import { z } from 'zod';

/** The presets a player can pick, from the lightest frame to the heaviest. */
export const QUALITY_PRESET_NAMES = ['low', 'medium', 'high'] as const;
export type QualityPresetName = (typeof QUALITY_PRESET_NAMES)[number];

/** `full` is the current water look. `simple` is a cheaper shader without the extra passes. */
export type WaterMode = 'full' | 'simple';

const metres = (max: number): z.ZodNumber => z.number().positive().max(max);

const presetSchema = z
  .strictObject({
    /** Fraction of the canvas size the scene is drawn at. The picture is scaled up to the screen. */
    renderScale: z.number().min(0.25).max(1),
    shadows: z.strictObject({
      enabled: z.boolean(),
      /** Shadow map width and height in pixels. */
      mapSize: z.number().int().min(256).max(4096),
      /** Half-width in metres of the area around the player that gets sun shadows. */
      extentMeters: metres(500),
      /** The map is redrawn once every this many frames while the player and the sun stay still. 1 redraws every frame. */
      updateEveryFrames: z.number().int().min(1).max(30),
      /** The map is also redrawn as soon as the shadow area has moved this far since the last draw. */
      staleMeters: metres(10),
      treeShadows: z.boolean(),
      characterShadows: z.boolean(),
    }),
    vegetation: z.strictObject({
      /** Plants and stones are drawn up to this distance from the camera. */
      drawDistanceMeters: metres(500),
      grassDrawDistanceMeters: metres(500),
      /** 0.2 to 1. Scales how many plants are placed. */
      grassDensity: z.number().min(0.2).max(1),
    }),
    /** Distances where a tree switches to its next simpler level, and where it stops being drawn. */
    treeLod: z.strictObject({
      detailedMeters: metres(1000),
      mediumMeters: metres(1000),
      farMeters: metres(2000),
    }),
    bloom: z.boolean(),
    water: z.enum(['full', 'simple']),
    anisotropy: z.number().int().min(1).max(16),
  })
  .superRefine((preset, ctx) => {
    if (preset.treeLod.mediumMeters <= preset.treeLod.detailedMeters) {
      ctx.addIssue({ code: 'custom', path: ['treeLod', 'mediumMeters'], message: 'mediumMeters must be greater than detailedMeters' });
    }
    if (preset.treeLod.farMeters <= preset.treeLod.mediumMeters) {
      ctx.addIssue({ code: 'custom', path: ['treeLod', 'farMeters'], message: 'farMeters must be greater than mediumMeters' });
    }
    if (preset.vegetation.grassDrawDistanceMeters > preset.vegetation.drawDistanceMeters) {
      ctx.addIssue({ code: 'custom', path: ['vegetation', 'grassDrawDistanceMeters'], message: 'grassDrawDistanceMeters must not exceed drawDistanceMeters' });
    }
  });

const configSchema = z.strictObject({
  formatVersion: z.literal(1),
  presets: z.strictObject({ low: presetSchema, medium: presetSchema, high: presetSchema }),
});

/** Everything one preset decides about how heavy a frame is. */
export type QualitySettings = z.infer<typeof presetSchema>;

export interface QualityConfig {
  readonly presets: Readonly<Record<QualityPresetName, QualitySettings>>;
}

/** Reads `config/quality.json`. Unknown keys, missing presets and out-of-range numbers are reported, not ignored. */
export function parseQualityConfig(raw: unknown): Result<QualityConfig, readonly string[]> {
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    return err(parsed.error.issues.map((issue) => `${issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)'}: ${issue.message}`));
  }
  return ok({ presets: parsed.data.presets });
}

export function isQualityPresetName(value: unknown): value is QualityPresetName {
  return typeof value === 'string' && (QUALITY_PRESET_NAMES as readonly string[]).includes(value);
}
