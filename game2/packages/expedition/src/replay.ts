import type { DomainEvent, ExpeditionModule, LogReader, Result, ZoneConfig } from '@game2/contracts';
import { err, LOG_FORMAT_VERSION, ok } from '@game2/contracts';
import { isCoreEvent, reduceCore, type MatchState } from './core-module.js';
import { createExpeditionEngine } from './engine.js';
import { createMemoryLogStore } from './log-memory.js';
import { initialiseState } from './pipeline.js';
import { buildModuleGraph, type ModuleRegistry } from './registry.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { validateZoneConfig, zoneConfigSha256 } from './zone-config.js';

export interface ReplayError { readonly message: string; }
export interface VerifyError { readonly message: string; readonly tick?: number; }
export interface ReplayDependencies {
  readonly zoneConfig: ZoneConfig;
  readonly zoneConfigBytes?: Uint8Array;
  readonly modules: readonly ExpeditionModule<unknown>[];
}

function owner(type: string): string { return type.slice(0, type.indexOf('/')); }
function name(type: string): string { return type.slice(type.indexOf('/') + 1); }

function compatible(reader: LogReader, dependencies: ReplayDependencies): Result<ModuleRegistry, ReplayError> {
  if (reader.header.logFormatVersion !== LOG_FORMAT_VERSION) return err({ message: `logFormatVersion mismatch: ${reader.header.logFormatVersion}` });
  const zones = validateZoneConfig(dependencies.zoneConfig);
  if (!zones.ok) return err({ message: zones.error.message });
  const bytes = dependencies.zoneConfigBytes ?? utf8ToBytes(JSON.stringify(zones.value));
  if (reader.header.zoneConfig.sha256 !== zoneConfigSha256(bytes)) return err({ message: 'zoneConfig hash mismatch' });
  const graph = buildModuleGraph(dependencies.modules);
  if (!graph.ok) return err({ message: graph.error.message });
  if (reader.header.modules.length !== graph.value.modules.length) return err({ message: 'module list mismatch' });
  for (const [index, module] of graph.value.modules.entries()) {
    const logged = reader.header.modules[index];
    if (logged === undefined || logged.id !== module.id || logged.version !== module.version) return err({ message: `module mismatch at ${module.id}` });
  }
  return ok(graph.value);
}

function apply(state: MatchState, event: DomainEvent, modules: ReadonlyMap<string, ExpeditionModule<unknown>>): MatchState {
  const id = owner(event.type);
  if (id === 'core') {
    if (!isCoreEvent(event.type)) throw new Error(`Unknown core event ${event.type}`);
    return { ...state, core: reduceCore(state.core, event) };
  }
  const module = modules.get(id);
  const reducer = module?.reducers[name(event.type)];
  if (module === undefined || reducer === undefined) throw new Error(`Unknown event ${event.type}`);
  return { ...state, modules: { ...state.modules, [module.id]: reducer(state.modules[module.id], event) } };
}

export async function replay(reader: LogReader, dependencies: ReplayDependencies): Promise<Result<MatchState, ReplayError>> {
  const graph = compatible(reader, dependencies);
  if (!graph.ok) return graph;
  let state: MatchState;
  try {
    state = initialiseState(reader.header.matchConfig, graph.value);
    for await (const record of reader.records()) {
      for (const event of record.events) state = apply(state, event, graph.value.byId as ReadonlyMap<string, ExpeditionModule<unknown>>);
    }
  } catch (error) {
    return err({ message: error instanceof Error ? error.message : 'Replay failed' });
  }
  return ok(state);
}

export async function verify(reader: LogReader, dependencies: ReplayDependencies): Promise<Result<void, VerifyError>> {
  const graph = compatible(reader, dependencies);
  if (!graph.ok) return err({ message: graph.error.message });
  const log = createMemoryLogStore();
  const engineDependencies = dependencies.zoneConfigBytes === undefined
    ? { matchConfig: reader.header.matchConfig, zoneConfig: dependencies.zoneConfig, modules: dependencies.modules, log }
    : { matchConfig: reader.header.matchConfig, zoneConfig: dependencies.zoneConfig, zoneConfigBytes: dependencies.zoneConfigBytes, modules: dependencies.modules, log };
  const engine = await createExpeditionEngine(engineDependencies);
  if (!engine.ok) return err({ message: engine.error.message });
  try {
    for await (const expected of reader.records()) {
      for (const command of expected.commands) engine.value.submit(command);
      const produced = await engine.value.tick(expected.poses);
      if (JSON.stringify(produced.record.events) !== JSON.stringify(expected.events)) return err({ message: `Event mismatch at tick ${expected.tick}`, tick: expected.tick });
    }
  } catch (error) {
    return err({ message: error instanceof Error ? error.message : 'Verification log persistence failed' });
  }
  return ok(undefined);
}
