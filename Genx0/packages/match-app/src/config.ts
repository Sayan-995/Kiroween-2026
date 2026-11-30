import { err, ok } from '@game2/contracts';
import type { Result } from '@game2/contracts';
import { z } from 'zod';
import { DEFAULT_RULE_NUMBERS, issuesOf, ruleNumbersSchema, validateMatchRules } from './rules.js';
import type { ConfigError, MatchRuleNumbers, MatchRules, SpawnPoint } from './rules.js';

export interface NetOptions {
  /** Poses sent per second. */
  readonly poseHz: number;
  /** Remote players are drawn this far in the past. */
  readonly interpolationDelayMs: number;
  /** A remote player with no pose for this long is hidden. */
  readonly poseTimeoutMs: number;
}
export interface ServerOptions {
  /** Address the server listens on. `0.0.0.0` lets other PCs on the network connect; `127.0.0.1` keeps it local. */
  readonly host: string;
  readonly port: number;
  readonly maxRooms: number;
}
export interface UiOptions {
  /** Whether the health bar over other players is drawn. */
  readonly enemyHealthBars: boolean;
}

/** `config/match.json` without the spawn point list (that file is separate). */
export interface MatchConfig {
  readonly rules: MatchRuleNumbers;
  readonly net: NetOptions;
  readonly server: ServerOptions;
  readonly ui: UiOptions;
}

export const DEFAULT_NET_OPTIONS: NetOptions = Object.freeze({ poseHz: 30, interpolationDelayMs: 100, poseTimeoutMs: 5000 });
export const DEFAULT_SERVER_OPTIONS: ServerOptions = Object.freeze({ host: '0.0.0.0', port: 8787, maxRooms: 64 });
export const DEFAULT_UI_OPTIONS: UiOptions = Object.freeze({ enemyHealthBars: false });

const netSchema = z.strictObject({
  poseHz: z.number().int().min(1).max(60),
  interpolationDelayMs: z.number().int().min(0).max(1000),
  poseTimeoutMs: z.number().int().min(500).max(60_000),
});
const serverSchema = z.strictObject({
  host: z.union([z.ipv4(), z.literal('localhost')]),
  port: z.number().int().min(1).max(65_535),
  maxRooms: z.number().int().min(1).max(10_000),
});
const uiSchema = z.strictObject({ enemyHealthBars: z.boolean() });

const sectionKeys = ['rules', 'net', 'server', 'ui'] as const;

/** Reads `config/match.json`. Missing sections and keys take their defaults; unknown keys are errors. */
export function parseMatchConfig(raw: unknown): Result<MatchConfig, readonly ConfigError[]> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return err([{ key: '(root)', message: 'must be an object' }]);
  const file = raw as Record<string, unknown>;
  const errors: ConfigError[] = [];
  for (const key of Object.keys(file)) {
    if (!(sectionKeys as readonly string[]).includes(key)) errors.push({ key, message: 'unknown section' });
  }
  const section = (name: (typeof sectionKeys)[number], defaults: object): unknown => {
    const given = file[name];
    if (given === undefined) return { ...defaults };
    if (typeof given !== 'object' || given === null || Array.isArray(given)) {
      errors.push({ key: name, message: 'must be an object' });
      return { ...defaults };
    }
    return { ...defaults, ...(given as Record<string, unknown>) };
  };
  const rules = ruleNumbersSchema.safeParse(section('rules', DEFAULT_RULE_NUMBERS));
  const net = netSchema.safeParse(section('net', DEFAULT_NET_OPTIONS));
  const server = serverSchema.safeParse(section('server', DEFAULT_SERVER_OPTIONS));
  const ui = uiSchema.safeParse(section('ui', DEFAULT_UI_OPTIONS));
  if (!rules.success) errors.push(...issuesOf(rules.error, 'rules.'));
  if (!net.success) errors.push(...issuesOf(net.error, 'net.'));
  if (!server.success) errors.push(...issuesOf(server.error, 'server.'));
  if (!ui.success) errors.push(...issuesOf(ui.error, 'ui.'));
  if (errors.length > 0 || !rules.success || !net.success || !server.success || !ui.success) return err(errors);
  return ok({ rules: rules.data, net: net.data, server: server.data, ui: ui.data });
}

export const SPAWN_POINTS_FORMAT_VERSION = 1;

const spawnFileSchema = z.strictObject({
  formatVersion: z.literal(SPAWN_POINTS_FORMAT_VERSION),
  points: z.array(z.strictObject({ x: z.number().int(), z: z.number().int() })).min(1).max(256),
});

/** Reads `config/spawn-points.json` (integer centimetres). */
export function parseSpawnPoints(raw: unknown): Result<readonly SpawnPoint[], readonly ConfigError[]> {
  const parsed = spawnFileSchema.safeParse(raw);
  if (!parsed.success) return err(issuesOf(parsed.error));
  return ok(parsed.data.points.map((p) => ({ x: p.x, z: p.z })));
}

/** Puts the rule numbers and the spawn points together and validates the result. */
export function buildRules(config: MatchConfig, spawnPoints: readonly SpawnPoint[]): Result<MatchRules, readonly ConfigError[]> {
  return validateMatchRules({ ...config.rules, spawnPoints });
}
