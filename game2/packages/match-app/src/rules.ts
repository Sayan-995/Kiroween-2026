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
  /** Health taken by a body hit. */
  readonly bodyDamage: number;
  /** A head hit does `bodyDamage * headMultiplier`. */
  readonly headMultiplier: number;
  readonly respawnDelayMs: number;
  /** Time after a join or respawn during which a player cannot be hit. */
  readonly spawnProtectionMs: number;
  readonly maxPlayers: number;
  readonly playerHeightMm: number;
  readonly spawnPoints: readonly SpawnPoint[];
}

export type MatchRuleNumbers = Omit<MatchRules, 'spawnPoints'>;

export const DEFAULT_RULE_NUMBERS: MatchRuleNumbers = Object.freeze({
  maxHealth: 100,
  bodyDamage: 20,
  headMultiplier: 2,
  respawnDelayMs: 3000,
  spawnProtectionMs: 1500,
  maxPlayers: 8,
  playerHeightMm: 1800,
});

export interface ConfigError {
  readonly key: string;
  readonly message: string;
}

/** Player ids and session ids. Keeps keys such as `__proto__` out of the state. */
export const MATCH_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

const spawnPointSchema = z.strictObject({
  x: z.number().int().min(-1_000_000).max(1_000_000),
  z: z.number().int().min(-1_000_000).max(1_000_000),
});

const ruleNumbersShape = {
  maxHealth: z.number().int().min(1).max(10_000),
  bodyDamage: z.number().int().min(1).max(10_000),
  headMultiplier: z.number().int().min(1).max(10),
  respawnDelayMs: z.number().int().min(0).max(600_000),
  spawnProtectionMs: z.number().int().min(0).max(60_000),
  maxPlayers: z.number().int().min(1).max(32),
  playerHeightMm: z.number().int().min(500).max(5000),
};

export const ruleNumbersSchema = z.strictObject(ruleNumbersShape);
export const matchRulesSchema = z.strictObject({ ...ruleNumbersShape, spawnPoints: z.array(spawnPointSchema).min(1).max(256) });

export function issuesOf(error: z.ZodError, prefix = ''): readonly ConfigError[] {
  return error.issues.map((issue) => ({
    key: `${prefix}${issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)'}`,
    message: issue.message,
  }));
}

/** Validates a complete set of rules, with every wrong key named. */
export function validateMatchRules(raw: unknown): Result<MatchRules, readonly ConfigError[]> {
  const parsed = matchRulesSchema.safeParse(raw);
  if (!parsed.success) return err(issuesOf(parsed.error));
  return ok(Object.freeze({ ...parsed.data, spawnPoints: Object.freeze(parsed.data.spawnPoints.map((p) => Object.freeze({ x: p.x, z: p.z }))) }));
}

/**
 * Hex SHA-256 of the canonical form of the rules. A player can only join a room whose server has the same fingerprint,
 * so a client and a server with different numbers or spawn points never play together by accident.
 */
export function rulesFingerprint(rules: MatchRules, hash: HashAlgorithm): string {
  return hashCanonicalHex(hash, {
    maxHealth: rules.maxHealth,
    bodyDamage: rules.bodyDamage,
    headMultiplier: rules.headMultiplier,
    respawnDelayMs: rules.respawnDelayMs,
    spawnProtectionMs: rules.spawnProtectionMs,
    maxPlayers: rules.maxPlayers,
    playerHeightMm: rules.playerHeightMm,
    spawnPoints: rules.spawnPoints.map((p) => ({ x: p.x, z: p.z })),
  });
}
