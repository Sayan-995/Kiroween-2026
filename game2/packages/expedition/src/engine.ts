import type { Command, ExpeditionModule, LogHeader, LogStore, MatchConfig, Rejection, Result, RuleInt, TickRecord, ZoneConfig } from '@game2/contracts';
import { err, LOG_FORMAT_VERSION, ok } from '@game2/contracts';
import { buildModuleGraph, type RegistryError } from './registry.js';
import { createModuleRng } from './rng.js';
import { initialiseState, runTickPipeline, validateCommand } from './pipeline.js';
import { stateHash } from './state-hash.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { validateZoneConfig, zoneConfigSha256 } from './zone-config.js';
import type { MatchState } from './core-module.js';

export interface EngineError {
  readonly code: 'INVALID_MATCH_CONFIG' | 'INVALID_ZONE_CONFIG' | 'REGISTRY' | 'INITIAL_STATE' | 'STOPPED';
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
  tick(poses: readonly import('@game2/contracts').PoseSample[]): TickResult;
  stateHash(): string;
}

export interface EngineDependencies {
  readonly matchConfig: MatchConfig;
  readonly zoneConfig: ZoneConfig;
  readonly zoneConfigBytes?: Uint8Array;
  readonly modules: readonly ExpeditionModule<unknown>[];
  readonly log: LogStore;
}

function validateMatchConfig(config: MatchConfig, modules: readonly ExpeditionModule<unknown>[], zoneConfig: ZoneConfig): string | null {
  if (!Number.isSafeInteger(config.seed) || config.seed < 0 || config.seed > 0xffffffff) return 'matchConfig.seed must be an unsigned 32-bit safe integer';
  if (!Number.isSafeInteger(config.partySize) || config.partySize < 1 || config.partySize > 4) return 'matchConfig.partySize must be an integer from 1 to 4';
  if (config.party.length !== config.partySize) return 'matchConfig.partySize must equal matchConfig.party.length';
  const members = new Set<string>();
  for (const [index, member] of config.party.entries()) {
    if (member.id.length === 0) return `matchConfig.party[${index}].id must not be empty`;
    if (members.has(member.id)) return `matchConfig.party[${index}].id duplicates ${member.id}`;
    members.add(member.id);
    if (member.kind !== 'human' && member.kind !== 'ai') return `matchConfig.party[${index}].kind is invalid`;
  }
  if (config.zoneConfigVersion !== zoneConfig.formatVersion) return 'matchConfig.zoneConfigVersion does not match zoneConfig.formatVersion';
  if (config.modules.length !== modules.length) return 'matchConfig.modules does not match enabled modules';
  for (const module of modules) {
    const enabled = config.modules.find((entry) => entry.id === module.id);
    if (enabled === undefined || enabled.version !== module.version) return `matchConfig.modules is missing ${module.id}@${module.version}`;
  }
  return null;
}

export function createExpeditionEngine(dependencies: EngineDependencies): Result<ExpeditionEngine, EngineError> {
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
  let stopped: EngineError | null = null;
  const queued: Command[] = [];
  void dependencies.log.append(header);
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
    tick(poses: readonly import('@game2/contracts').PoseSample[]): TickResult {
      if (stopped !== null) return { record: { tick: state.core.tick, poses: [], commands: [], events: [] }, rejections: [] };
      const pending = queued.splice(0, queued.length);
      try {
        const result = runTickPipeline({ state, poses, queued: pending, registry: graph.value, matchConfig: dependencies.matchConfig, zoneConfig: zones.value });
        state = result.state;
        void dependencies.log.append(result.record);
        return { record: result.record, rejections: result.rejections };
      } catch (error) {
        stopped = { code: 'STOPPED', message: error instanceof Error ? error.message : 'Rule pipeline failed' };
        return { record: { tick: state.core.tick as RuleInt, poses: [], commands: [], events: [] }, rejections: [] };
      }
    },
    stateHash(): string { return stateHash(state); },
  });
}
