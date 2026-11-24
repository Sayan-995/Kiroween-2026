import { err, ok } from '@game2/contracts';
import type { Result } from '@game2/contracts';
import { z } from 'zod';
import { REFERENCE_ACTOR_HEIGHT } from './hit-test.js';
import { DEFAULT_NPC_BRAIN_CONFIG } from './npc-brain.js';
import type { NpcBrainConfig } from './npc-brain.js';
import { DEFAULT_WEAPON_CONFIG } from './weapon-sim.js';
import type { WeaponConfig } from './weapon-sim.js';

/** What a person tunes in `config/npc.json`. Lengths are metres, times are fixed steps (60 per second), angles radians. */
export interface NpcConfig {
  /** Standing height. Hit volumes, eye height, movement capsule, animation pace and drawing size all follow it. */
  readonly heightMeters: number;
  readonly maxHealth: number;
  /** Top speed on foot. The player walks at 5. */
  readonly moveSpeed: number;
  /** Closer than this the NPC backs away. */
  readonly engageMin: number;
  /** Farther than this the NPC walks toward the target. */
  readonly engageMax: number;
  /** Longest shot. */
  readonly fireRange: number;
  /** Largest angle a bullet misses its aim point by. */
  readonly maxSpreadRad: number;
  /** Steps between two shots. */
  readonly fireIntervalTicks: number;
  readonly reloadTicks: number;
  /** A burst is `burstTicks` of fire, standing still, followed by `pauseTicks` of moving. */
  readonly burstTicks: number;
  readonly pauseTicks: number;
}

export const DEFAULT_NPC_CONFIG: NpcConfig = Object.freeze({
  heightMeters: 2.1,
  maxHealth: 100,
  moveSpeed: 4,
  engageMin: 9,
  engageMax: 22,
  fireRange: 80,
  maxSpreadRad: 0.02,
  fireIntervalTicks: 10,
  reloadTicks: 150,
  burstTicks: 48,
  pauseTicks: 42,
});

export interface NpcConfigError {
  readonly key: string;
  readonly message: string;
}

const schema = z
  .strictObject({
    heightMeters: z.number().min(0.5).max(5),
    maxHealth: z.number().int().min(1).max(100000),
    moveSpeed: z.number().positive().max(8.5),
    engageMin: z.number().min(0).max(500),
    engageMax: z.number().positive().max(500),
    fireRange: z.number().positive().max(300),
    maxSpreadRad: z.number().min(0).max(0.5),
    fireIntervalTicks: z.number().int().min(1).max(600),
    reloadTicks: z.number().int().min(1).max(3600),
    burstTicks: z.number().int().min(1).max(3600),
    pauseTicks: z.number().int().min(0).max(3600),
  })
  .refine((c) => c.engageMax > c.engageMin, { path: ['engageMax'], message: 'engageMax must be greater than engageMin' });

/** Merges overrides (for example the parsed `config/npc.json`) over the defaults and validates the result. */
export function resolveNpcConfig(overrides: unknown): Result<NpcConfig, readonly NpcConfigError[]> {
  if (overrides !== undefined && overrides !== null && (typeof overrides !== 'object' || Array.isArray(overrides))) {
    return err([{ key: '(root)', message: 'the NPC config must be an object' }]);
  }
  const parsed = schema.safeParse({ ...DEFAULT_NPC_CONFIG, ...((overrides ?? {}) as Record<string, unknown>) });
  if (parsed.success) return ok(Object.freeze({ ...parsed.data }));
  return err(
    parsed.error.issues.map((issue) => ({
      key: issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)',
      message: issue.message,
    })),
  );
}

/** Eye height, hips and capsule of a 1.8 m character, which are scaled in proportion to the real height. */
const REFERENCE_EYE_HEIGHT = 1.62;
const REFERENCE_CAPSULE_HEIGHT = 1.76;
const REFERENCE_CAPSULE_RADIUS = 0.35;

/** Everything the simulation needs, worked out from the config. */
export interface NpcSetup {
  readonly height: number;
  readonly maxHealth: number;
  /** Overrides for the movement rules (see resolveMovementConfig). */
  readonly movementOverrides: Readonly<Record<string, number>>;
  readonly brain: NpcBrainConfig;
  readonly weapon: WeaponConfig;
  readonly maxSpread: number;
  readonly shotRange: number;
}

export function deriveNpcSetup(config: NpcConfig): NpcSetup {
  const k = config.heightMeters / REFERENCE_ACTOR_HEIGHT;
  return {
    height: config.heightMeters,
    maxHealth: config.maxHealth,
    movementOverrides: {
      moveSpeed: config.moveSpeed,
      capsuleHeight: REFERENCE_CAPSULE_HEIGHT * k,
      capsuleRadius: REFERENCE_CAPSULE_RADIUS * k,
    },
    brain: {
      ...DEFAULT_NPC_BRAIN_CONFIG,
      engageMin: config.engageMin,
      engageMax: config.engageMax,
      fireRange: config.fireRange,
      burstTicks: config.burstTicks,
      pauseTicks: config.pauseTicks,
      eyeHeight: REFERENCE_EYE_HEIGHT * k,
    },
    // The NPC has no ammo packs to find, so its reserve never runs out.
    weapon: { ...DEFAULT_WEAPON_CONFIG, infiniteReserve: true, fireIntervalTicks: config.fireIntervalTicks, reloadTicks: config.reloadTicks },
    maxSpread: config.maxSpreadRad,
    shotRange: Math.max(config.fireRange, 150),
  };
}
