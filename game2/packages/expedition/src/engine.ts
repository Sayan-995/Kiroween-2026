import type { Command, ExpeditionModule, LogHeader, LogStore, MatchConfig, Rejection, Result, TickRecord, ZoneConfig } from '@game2/contracts';
import { err, LOG_FORMAT_VERSION, ok } from '@game2/contracts';
import { buildModuleGraph, type RegistryError } from './registry.js';
import { createModuleRng } from './rng.js';
import { initialiseState, runTickPipeline, validateCommand } from './pipeline.js';
import { stateHash } from './state-hash.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { validateZoneConfig, zoneConfigSha256 } from './zone-config.js';
import type { MatchState } from './core-module.js';

export interface EngineError {
  readonly code: 'INVALID_MATCH_CONFIG' | 'INVALID_ZONE_CONFIG' | 'REGISTRY' | 'INITIAL_STATE' | 'LOG_PERSISTENCE' | 'STOPPED';
  readonly message: string;
}

export interface TickResult {
  readonly record: TickRecord;
  readonly rejections: readonly Rejection[];
}

export interface ExpeditionEngine {
  readonly header: LogHeader;
  readonly state: Readonly<MatchState>;
  readonly stopped: EngineError | null;
  submit(command: Command): Rejection | null;
  tick(poses: readonly import('@game2/contracts').PoseSample[]): Promise<TickResult>;
  stateHash(): string;
}

export interface EngineDependencies {
  readonly matchConfig: MatchConfig;
  readonly zoneConfig: ZoneConfig;
  readonly zoneConfigBytes?: Uint8Array;
  readonly modules: readonly ExpeditionModule<unknown>[];
  readonly log: LogStore;
}

const ruleIntSchema = z.number().int().safe();
const matchConfigSchema = z.object({
  seed: ruleIntSchema.min(0).max(0xffffffff),
  partySize: ruleIntSchema.min(1).max(4),
  party: z.array(z.object({ id: z.string().min(1), kind: z.enum(['human', 'ai']), role: z.string().min(1) })),
  modules: z.array(z.object({ id: z.string().min(1), version: ruleIntSchema })),
  zoneConfigVersion: ruleIntSchema,
  tuning: z.record(z.string(), z.unknown()).optional(),
}).strict();

function findNonJsonRuleValue(value: unknown, path: string, ancestors: Set<object>): string | null {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return null;
  if (typeof value === 'number') return Number.isSafeInteger(value) && !Object.is(value, -0) ? null : path;
  if (Array.isArray(value)) {
    if (ancestors.has(value)) return path;
    ancestors.add(value);
    for (let index = 0; index < value.length; index += 1) {
      const invalid = findNonJsonRuleValue(value[index], `${path}[${index}]`, ancestors);
      if (invalid !== null) return invalid;
    }
    ancestors.delete(value);
    return null;
  }
  if (typeof value !== 'object') return path;
  if (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null) return path;
  if (Object.getOwnPropertyNames(value).length !== Object.keys(value).length || Object.getOwnPropertySymbols(value).length > 0 || ancestors.has(value)) return path;
  ancestors.add(value);
  for (const [key, child] of Object.entries(value)) {
    const invalid = findNonJsonRuleValue(child, `${path}.${key}`, ancestors);
    if (invalid !== null) return invalid;
  }
  ancestors.delete(value);
  return null;
}

function validateMatchConfig(config: MatchConfig, modules: readonly ExpeditionModule<unknown>[], zoneConfig: ZoneConfig): string | null {
  const parsed = matchConfigSchema.safeParse(config);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const field = issue?.path.length === 0 ? 'matchConfig' : `matchConfig.${issue?.path.join('.')}`;
    return `${field} is invalid`;
  }
  const nonJson = findNonJsonRuleValue(config, 'matchConfig', new Set<object>());
  if (nonJson !== null) return `${nonJson} is not JSON-round-trippable`;
  if (config.party.length !== config.partySize) return 'matchConfig.partySize must equal matchConfig.party.length';
  const members = new Set<string>();
  for (const [index, member] of config.party.entries()) {
    if (members.has(member.id)) return `matchConfig.party[${index}].id duplicates ${member.id}`;
    members.add(member.id);
  }
  if (config.zoneConfigVersion !== zoneConfig.formatVersion) return 'matchConfig.zoneConfigVersion does not match zoneConfig.formatVersion';
  if (config.modules.length !== modules.length) return 'matchConfig.modules does not match enabled modules';
  const enabledIds = new Set<string>();
  for (const [index, enabled] of config.modules.entries()) {
    if (enabledIds.has(enabled.id)) return `matchConfig.modules[${index}].id duplicates ${enabled.id}`;
    enabledIds.add(enabled.id);
  }
  for (const module of modules) {
    const enabled = config.modules.find((entry) => entry.id === module.id);
    if (enabled === undefined || enabled.version !== module.version) return `matchConfig.modules is missing ${module.id}@${module.version}`;
  }
  return null;
}

function stoppedRecord(state: MatchState): TickResult {
  return { record: { tick: state.core.tick, poses: [], commands: [], events: [] }, rejections: [] };
}

export async function createExpeditionEngine(dependencies: EngineDependencies): Promise<Result<ExpeditionEngine, EngineError>> {
  const zones = validateZoneConfig(dependencies.zoneConfig);
  if (!zones.ok) return err({ code: 'INVALID_ZONE_CONFIG', message: zones.error.message });
  const graph = buildModuleGraph(dependencies.modules);
  if (!graph.ok) return err({ code: 'REGISTRY', message: (graph.error as RegistryError).message });
  const configError = validateMatchConfig(dependencies.matchConfig, graph.value.modules, zones.value);
  if (configError !== null) return err({ code: 'INVALID_MATCH_CONFIG', message: configError });
  const bytes = dependencies.zoneConfigBytes ?? utf8ToBytes(JSON.stringify(zones.value));
  const header: LogHeader = {
    logFormatVersion: LOG_FORMAT_VERSION,
    matchConfig: dependencies.matchConfig,
    zoneConfig: { formatVersion: zones.value.formatVersion, sha256: zoneConfigSha256(bytes) },
    modules: graph.value.modules.map((module) => ({ id: module.id, version: module.version })),
  };
  let state: MatchState;
  try {
    state = initialiseState(dependencies.matchConfig, graph.value);
  } catch (error) {
    return err({ code: 'INITIAL_STATE', message: error instanceof Error ? error.message : 'Initial state failed' });
  }
  try {
    await dependencies.log.append(header);
  } catch (error) {
    return err({ code: 'LOG_PERSISTENCE', message: error instanceof Error ? error.message : 'Could not persist log header' });
  }
  let stopped: EngineError | null = null;
  const queued: Command[] = [];
  let tickChain: Promise<void> = Promise.resolve();
  return ok({
    header,
    get state(): Readonly<MatchState> { return state; },
    get stopped(): EngineError | null { return stopped; },
    submit(command: Command): Rejection | null {
      if (stopped !== null) return { command, code: 'STOPPED', message: stopped.message };
      const streams = new Map(graph.value.modules.map((module) => [module.id as string, createModuleRng(dependencies.matchConfig.seed, module.id, state.core.rng[module.id])]));
      const refused = validateCommand(state, graph.value, dependencies.matchConfig, streams, command);
      if (refused !== null) return refused;
      queued.push(command);
      return null;
    },
    tick(poses: readonly import('@game2/contracts').PoseSample[]): Promise<TickResult> {
      const scheduled = tickChain.then(async () => {
        if (stopped !== null) return stoppedRecord(state);
        const pending = queued.splice(0, queued.length);
        let result: ReturnType<typeof runTickPipeline>;
        try {
          result = runTickPipeline({ state, poses, queued: pending, registry: graph.value, matchConfig: dependencies.matchConfig, zoneConfig: zones.value });
        } catch (error) {
          stopped = { code: 'STOPPED', message: error instanceof Error ? error.message : 'Rule pipeline failed' };
          return stoppedRecord(state);
        }
        try {
          await dependencies.log.append(result.record);
        } catch (error) {
          stopped = { code: 'LOG_PERSISTENCE', message: error instanceof Error ? error.message : 'Could not persist tick record' };
          throw new Error(stopped.message);
        }
        state = result.state;
        return { record: result.record, rejections: result.rejections };
      });
      tickChain = scheduled.then(() => undefined, () => undefined);
      return scheduled;
    },
    stateHash(): string { return stateHash(state); },
  });
}
