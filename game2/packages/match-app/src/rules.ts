import { err, ok } from '@game2/contracts';
import type { Result } from '@game2/contracts';
import { hashCanonicalHex } from '@syncengine/canonical';
import type { HashAlgorithm } from '@syncengine/contracts';
import { z } from 'zod';

/** One ground position of the spawn point list, in integer centimetres. */
export interface SpawnPoint {
  readonly x: number;
  readonly z: number;
}

/** The numbers the rules use. Every player and the server must have the same ones (see `rulesFingerprint`). */
export interface MatchRules {
  readonly maxHealth: number;
  /** Health taken by a head hit at close range. */
  readonly headDamage: number;
  /** Health taken by a chest or trunk hit at close range. */
  readonly bodyDamage: number;
  /** Health taken by an arm hit at close range. */
  readonly armDamage: number;
  /** Health taken by a leg hit at close range. */
  readonly legDamage: number;
  /** Up to this distance (cm) a hit does full damage; see `hitDamage`. */
  readonly falloffStartCm: number;
  /** From this distance (cm) on a hit does `falloffMinPercent` of its damage. */
  readonly falloffEndCm: number;
  readonly falloffMinPercent: number;
  /** No single hit takes more health than this. */
  readonly maxHitDamage: number;
  readonly respawnDelayMs: number;
  /** Time after the match start or a respawn during which a player cannot be hit. */
  readonly spawnProtectionMs: number;
  readonly maxPlayers: number;
  readonly playerHeightMm: number;
  /** Length of the lobby: the match starts this long after the room is created. */
  readonly lobbyDurationMs: number;
  /** Length of the match. From `startsAt + matchDurationMs` on nobody can hit, respawn or transform, and the scores are final. */
  readonly matchDurationMs: number;
  /** Least distance between two points of the spawn list, in centimetres. Players start on distinct points. */
  readonly minSpawnDistanceCm: number;
  /** Longest time a player stays in an animal form. Then it counts as the soldier again. */
  readonly maxFormMs: number;
  /** Wait after an animal form ended (early or at the limit) before the next transformation. */
  readonly formCooldownMs: number;
  /** The forms other than the soldier that a player may take, for example `eagle`. */
  readonly animalForms: readonly string[];
  /**
   * Most health kits a player has out at once (0 turns them off). Kits are the player's own: nobody else sees or takes
   * them. None is out at full health; the more health is missing, the more are out (see `wantedPickups`).
   */
  readonly healthKitCount: number;
  /** Health a kit gives, in percent of `maxHealth` (at least 1 health). */
  readonly healthKitPercent: number;
  /** After a player took one of its kits, that kit is back (in a new place) this much later. */
  readonly healthKitRespawnMs: number;
  /** Health a venomous bite (the snake's attack) takes at once. */
  readonly biteDamage: number;
  /** After a bite the target loses this much health every second until it touches a health kit, respawns or dies. */
  readonly venomDamagePerSecond: number;
  /** Least time between two bites of one player. */
  readonly biteCooldownMs: number;
  /**
   * Most ammo packs a player has out at once (0 turns them off), its own like the kits. None is out while the soldier
   * holds its starting rounds or more. `healthKitCount + ammoPackCount` is at most `MAX_PICKUPS_PER_PLAYER`.
   */
  readonly ammoPackCount: number;
  /** Rounds a pack adds to the soldier's reserve. */
  readonly ammoPackRounds: number;
  /** After a player took one of its packs, that pack is back (in a new place) this much later. */
  readonly ammoPackRespawnMs: number;
  /** A new kit or pack lies about this far from its player when almost nothing is left (health or rounds). */
  readonly pickupNearCm: number;
  /** ... and about this far when almost nothing is missing. In between the distance grows with what is left. */
  readonly pickupFarCm: number;
  readonly spawnPoints: readonly SpawnPoint[];
}

/** A player never has more than this many kits and packs out together. */
export const MAX_PICKUPS_PER_PLAYER = 6;

export type MatchRuleNumbers = Omit<MatchRules, 'spawnPoints'>;

/** Time between the host's start action and the match start, so every screen can show the same countdown. */
export const START_DELAY_MS = 3000;
/** The form every player starts in and returns to. */
export const SOLDIER = 'soldier';
/** The animal form whose attack is a venomous bite. */
export const VENOM_FORM = 'snake';
/** Venom takes its health in whole steps of this length. */
export const VENOM_TICK_MS = 1000;
/** Form names: short lower-case words, as the keys of `config/forms.json`. */
export const FORM_NAME_PATTERN = /^[a-z][a-z0-9-]{0,15}$/;

export const DEFAULT_RULE_NUMBERS: MatchRuleNumbers = Object.freeze({
  maxHealth: 100,
  headDamage: 30,
  bodyDamage: 20,
  armDamage: 12,
  legDamage: 10,
  falloffStartCm: 1500,
  falloffEndCm: 6000,
  falloffMinPercent: 50,
  maxHitDamage: 50,
  respawnDelayMs: 10_000,
  spawnProtectionMs: 1500,
  maxPlayers: 16,
  playerHeightMm: 1800,
  lobbyDurationMs: 180_000,
  matchDurationMs: 600_000,
  minSpawnDistanceCm: 2000,
  maxFormMs: 30_000,
  formCooldownMs: 15_000,
  animalForms: Object.freeze(['eagle']),
  healthKitCount: 3,
  healthKitPercent: 1,
  healthKitRespawnMs: 20_000,
  biteDamage: 10,
  venomDamagePerSecond: 5,
  biteCooldownMs: 5000,
  ammoPackCount: 3,
  ammoPackRounds: 20,
  ammoPackRespawnMs: 20_000,
  pickupNearCm: 600,
  pickupFarCm: 5000,
});

export interface ConfigError {
  readonly key: string;
  readonly message: string;
}

/** Player ids and session ids. Keeps keys such as `__proto__` out of the state. */
export const MATCH_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Display names: 1 to 16 letters, digits, spaces, `_` or `-`, with no space at either end. */
export const DISPLAY_NAME_PATTERN = /^[A-Za-z0-9_-](?:[A-Za-z0-9 _-]{0,14}[A-Za-z0-9_-])?$/;

const COORDINATE_LIMIT = 1_000_000;

const spawnPointSchema = z.strictObject({
  x: z.number().int().min(-COORDINATE_LIMIT).max(COORDINATE_LIMIT),
  z: z.number().int().min(-COORDINATE_LIMIT).max(COORDINATE_LIMIT),
});

const ruleNumbersShape = {
  maxHealth: z.number().int().min(1).max(10_000),
  headDamage: z.number().int().min(1).max(10_000),
  bodyDamage: z.number().int().min(1).max(10_000),
  armDamage: z.number().int().min(1).max(10_000),
  legDamage: z.number().int().min(1).max(10_000),
  falloffStartCm: z.number().int().min(0).max(100_000),
  falloffEndCm: z.number().int().min(1).max(100_000),
  falloffMinPercent: z.number().int().min(1).max(100),
  maxHitDamage: z.number().int().min(1).max(10_000),
  respawnDelayMs: z.number().int().min(0).max(600_000),
  spawnProtectionMs: z.number().int().min(0).max(60_000),
  maxPlayers: z.number().int().min(1).max(32),
  playerHeightMm: z.number().int().min(500).max(5000),
  lobbyDurationMs: z.number().int().min(1000).max(600_000),
  matchDurationMs: z.number().int().min(10_000).max(7_200_000),
  minSpawnDistanceCm: z.number().int().min(0).max(100_000),
  maxFormMs: z.number().int().min(1000).max(600_000),
  formCooldownMs: z.number().int().min(0).max(600_000),
  animalForms: z
    .array(z.string().regex(FORM_NAME_PATTERN).refine((name) => name !== SOLDIER, 'the soldier is not an animal form'))
    .max(8)
    .refine((names) => new Set(names).size === names.length, 'names must not repeat'),
  healthKitCount: z.number().int().min(0).max(MAX_PICKUPS_PER_PLAYER),
  healthKitPercent: z.number().int().min(1).max(100),
  healthKitRespawnMs: z.number().int().min(0).max(600_000),
  biteDamage: z.number().int().min(0).max(10_000),
  venomDamagePerSecond: z.number().int().min(0).max(10_000),
  biteCooldownMs: z.number().int().min(0).max(600_000),
  ammoPackCount: z.number().int().min(0).max(MAX_PICKUPS_PER_PLAYER),
  ammoPackRounds: z.number().int().min(1).max(5000),
  ammoPackRespawnMs: z.number().int().min(0).max(600_000),
  pickupNearCm: z.number().int().min(100).max(100_000),
  pickupFarCm: z.number().int().min(100).max(100_000),
};

export const ruleNumbersSchema = z.strictObject(ruleNumbersShape);
export const matchRulesSchema = z.strictObject({ ...ruleNumbersShape, spawnPoints: z.array(spawnPointSchema).min(1).max(256) });

export function issuesOf(error: z.ZodError, prefix = ''): readonly ConfigError[] {
  return error.issues.map((issue) => ({
    key: `${prefix}${issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)'}`,
    message: issue.message,
  }));
}

/**
 * The spawn list must have a point for every player, and any two points must be at least `minSpawnDistanceCm` apart,
 * so that players on distinct points always start that far from each other. Integer arithmetic: coordinates are within
 * ±1,000,000 cm, so a squared distance stays below 2^53.
 */
function spawnListErrors(rules: MatchRules): readonly ConfigError[] {
  const points = rules.spawnPoints;
  const errors: ConfigError[] = [];
  if (points.length < rules.maxPlayers) {
    errors.push({ key: 'spawnPoints', message: `needs at least ${rules.maxPlayers} points for maxPlayers ${rules.maxPlayers}, has ${points.length}` });
  }
  const min = rules.minSpawnDistanceCm;
  const minSquared = min * min;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    if (a === undefined) continue;
    for (let j = i + 1; j < points.length; j += 1) {
      const b = points[j];
      if (b === undefined) continue;
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      const squared = dx * dx + dz * dz;
      if (squared < minSquared) {
        const metres = (Math.sqrt(squared) / 100).toFixed(2);
        errors.push({ key: `spawnPoints.${i}`, message: `is ${metres} m from point ${j}; minSpawnDistanceCm needs ${min / 100} m` });
      }
    }
  }
  return errors;
}

/** Validates a complete set of rules, with every wrong key named. */
export function validateMatchRules(raw: unknown): Result<MatchRules, readonly ConfigError[]> {
  const parsed = matchRulesSchema.safeParse(raw);
  if (!parsed.success) return err(issuesOf(parsed.error));
  const rules: MatchRules = Object.freeze({ ...parsed.data, animalForms: Object.freeze([...parsed.data.animalForms]), spawnPoints: Object.freeze(parsed.data.spawnPoints.map((p) => Object.freeze({ x: p.x, z: p.z }))) });
  const errors = [...spawnListErrors(rules)];
  if (rules.falloffEndCm <= rules.falloffStartCm) errors.push({ key: 'falloffEndCm', message: `must be greater than falloffStartCm (${rules.falloffStartCm})` });
  if (rules.healthKitCount + rules.ammoPackCount > MAX_PICKUPS_PER_PLAYER) {
    errors.push({ key: 'healthKitCount', message: `healthKitCount + ammoPackCount must be at most ${MAX_PICKUPS_PER_PLAYER}` });
  }
  if (rules.pickupFarCm < rules.pickupNearCm) errors.push({ key: 'pickupFarCm', message: `must be at least pickupNearCm (${rules.pickupNearCm})` });
  if (errors.length > 0) return err(errors);
  return ok(rules);
}

/**
 * Hex SHA-256 of the canonical form of the rules. A player can only join a room whose server has the same fingerprint,
 * so a client and a server with different numbers or spawn points never play together by accident.
 */
export function rulesFingerprint(rules: MatchRules, hash: HashAlgorithm): string {
  return hashCanonicalHex(hash, {
    maxHealth: rules.maxHealth,
    headDamage: rules.headDamage,
    bodyDamage: rules.bodyDamage,
    armDamage: rules.armDamage,
    legDamage: rules.legDamage,
    falloffStartCm: rules.falloffStartCm,
    falloffEndCm: rules.falloffEndCm,
    falloffMinPercent: rules.falloffMinPercent,
    maxHitDamage: rules.maxHitDamage,
    respawnDelayMs: rules.respawnDelayMs,
    spawnProtectionMs: rules.spawnProtectionMs,
    maxPlayers: rules.maxPlayers,
    playerHeightMm: rules.playerHeightMm,
    lobbyDurationMs: rules.lobbyDurationMs,
    matchDurationMs: rules.matchDurationMs,
    minSpawnDistanceCm: rules.minSpawnDistanceCm,
    maxFormMs: rules.maxFormMs,
    formCooldownMs: rules.formCooldownMs,
    animalForms: [...rules.animalForms],
    healthKitCount: rules.healthKitCount,
    healthKitPercent: rules.healthKitPercent,
    healthKitRespawnMs: rules.healthKitRespawnMs,
    biteDamage: rules.biteDamage,
    venomDamagePerSecond: rules.venomDamagePerSecond,
    biteCooldownMs: rules.biteCooldownMs,
    ammoPackCount: rules.ammoPackCount,
    ammoPackRounds: rules.ammoPackRounds,
    ammoPackRespawnMs: rules.ammoPackRespawnMs,
    pickupNearCm: rules.pickupNearCm,
    pickupFarCm: rules.pickupFarCm,
    spawnPoints: rules.spawnPoints.map((p) => ({ x: p.x, z: p.z })),
  });
}
