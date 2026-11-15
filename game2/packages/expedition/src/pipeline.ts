import type { Command, DomainEvent, ExpeditionModule, MatchConfig, ModuleContext, ModuleId, Rejection, RuleInt, RuleRng, TickRecord, ZoneConfig } from '@game2/contracts';
import { isRuleInt } from '@game2/contracts';
import { initialMatchState, isCoreCommand, isCoreEvent, recordPoses, reduceCore, type MatchState } from './core-module.js';
import { findNonRuleInt } from './int-math.js';
import type { ModuleRegistry } from './registry.js';
import { createModuleRng } from './rng.js';

export interface PipelineResult {
  readonly state: MatchState;
  readonly record: TickRecord;
  readonly rejections: readonly Rejection[];
}

function deepFreeze<T>(value: T): Readonly<T> {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function owner(type: string): string {
  return type.slice(0, type.indexOf('/'));
}

function localName(type: string): string {
  return type.slice(type.indexOf('/') + 1);
}

function rejection(command: Command, code: string, message: string): Rejection {
  return { command, code, message };
}

export function validateCoreCommand(state: MatchState, command: Command): Rejection | null {
  if (!/^[a-z0-9-]+\/[a-z0-9-]+$/.test(command.type)) return rejection(command, 'INVALID_TYPE', 'Command type must be module/name');
  if (command.actor !== 'system' && !state.core.party.some((member) => member.id === command.actor)) return rejection(command, 'UNKNOWN_ACTOR', `Unknown actor ${command.actor}`);
  if (command.actor === 'system' && owner(command.type) !== 'core') return rejection(command, 'ACTOR_NOT_ALLOWED', 'Only core system commands are allowed');
  const invalid = findNonRuleInt(command.payload);
  if (invalid !== null) return rejection(command, 'NON_INTEGER', `Command ${command.type} has a non-integer at ${invalid}`);
  return null;
}

function commandHandler(module: ExpeditionModule<unknown>, command: Command): ExpeditionModule<unknown>['commands'][string] | undefined {
  return module.commands[localName(command.type)];
}

export function validateCommand(state: MatchState, registry: ModuleRegistry, config: MatchConfig, rngs: ReadonlyMap<string, RuleRng>, command: Command): Rejection | null {
  const core = validateCoreCommand(state, command);
  if (core !== null) return core;
  const id = owner(command.type);
  if (id === 'core') return isCoreCommand(command.type) ? null : rejection(command, 'UNKNOWN_COMMAND', `Unknown core command ${command.type}`);
  const module = registry.byId.get(id as never);
  if (module === undefined) return rejection(command, 'UNKNOWN_COMMAND', `Unknown command ${command.type}`);
  const handler = commandHandler(module, command);
  if (handler === undefined) return rejection(command, 'UNKNOWN_COMMAND', `Unknown command ${command.type}`);
  const context = contextFor(state, module, config, rngs, () => '');
  return handler.validate(context, command);
}

function contextFor(state: MatchState, module: ExpeditionModule<unknown>, config: MatchConfig, rngs: ReadonlyMap<string, RuleRng>, allocate: () => string): ModuleContext<unknown> {
  return {
    tick: state.core.tick,
    self: deepFreeze(state.modules[module.id] ?? {}),
    core: deepFreeze(state.core),
    read: <T>(id: ModuleId): Readonly<T> => deepFreeze((state.modules[id] ?? {}) as T),
    rng: rngs.get(module.id) ?? createModuleRng(config.seed, module.id),
    newEntityId: allocate as ModuleContext<unknown>['newEntityId'],
    config: deepFreeze(config.tuning ?? {}),
  };
}

export function runTickPipeline(input: {
  readonly state: MatchState;
  readonly poses: readonly import('@game2/contracts').PoseSample[];
  readonly queued: readonly Command[];
  readonly registry: ModuleRegistry;
  readonly matchConfig: MatchConfig;
  readonly zoneConfig: ZoneConfig;
}): PipelineResult {
  let state = input.state;
  let nextEntity = state.core.nextEntity;
  const rngs = new Map<string, RuleRng>();
  for (const module of input.registry.modules) rngs.set(module.id, createModuleRng(input.matchConfig.seed, module.id, state.core.rng[module.id]));
  const allocate = (module: ExpeditionModule<unknown>): string => {
    nextEntity = (nextEntity + 1) as RuleInt;
    if (!isRuleInt(nextEntity)) throw new Error('Entity counter exceeds RuleInt range');
    return `${module.id}:${nextEntity}`;
  };
  const apply = (event: DomainEvent): void => {
    const invalid = findNonRuleInt(event.payload);
    if (invalid !== null) throw new Error(`NON_INTEGER ${event.type}.${invalid}`);
    const id = owner(event.type);
    if (id === 'core') {
      if (!isCoreEvent(event.type)) throw new Error(`Unknown core event ${event.type}`);
      state = { ...state, core: reduceCore(state.core, event) };
      return;
    }
    const module = input.registry.byId.get(id as never);
    const reducer = module?.reducers[localName(event.type)];
    if (module === undefined || reducer === undefined) throw new Error(`Unknown event ${event.type}`);
    const slice = state.modules[module.id];
    const reduced = reducer(slice, event);
    state = { ...state, modules: { ...state.modules, [module.id]: reduced } };
  };
  const poseEvents = recordPoses(state, input.poses, input.zoneConfig);
  const emitted: DomainEvent[] = [];
  for (const event of poseEvents) {
    apply(event);
    emitted.push(event);
  }
  const events: DomainEvent[] = [];
  const accepted: Command[] = [];
  const rejections: Rejection[] = [];
  for (const command of input.queued) {
    const refused = validateCommand(state, input.registry, input.matchConfig, rngs, command);
    if (refused !== null) {
      rejections.push(refused);
      continue;
    }
    accepted.push(command);
    const id = owner(command.type);
    if (id === 'core') {
      events.push({ type: 'core/weapon-action', payload: command.payload, cause: { kind: 'command', by: command.type } });
      continue;
    }
    const module = input.registry.byId.get(id as never);
    const handler = module === undefined ? undefined : commandHandler(module, command);
    if (module !== undefined && handler !== undefined) events.push(...handler.toEvents(contextFor(state, module, input.matchConfig, rngs, () => allocate(module)), command));
  }
  const systems = input.registry.modules.flatMap((module) => module.systems.map((system) => ({ module, system }))).sort((left, right) => left.system.order - right.system.order || left.module.id.localeCompare(right.module.id) || left.system.name.localeCompare(right.system.name));
  const tick = state.core.tick;
  for (const { module, system } of systems) {
    const period = system.period ?? 1 as RuleInt;
    const phase = system.phase ?? 0 as RuleInt;
    if (!isRuleInt(period) || period <= 0 || !isRuleInt(phase) || phase < 0 || phase >= period) throw new Error(`Invalid system schedule ${module.id}/${system.name}`);
    if (tick % period === phase) events.push(...system.run(contextFor(state, module, input.matchConfig, rngs, () => allocate(module))));
  }
  for (const event of events) {
    apply(event);
    emitted.push(event);
  }
  let observed = emitted;
  for (let round = 0; round < 8 && observed.length > 0; round += 1) {
    const followups: DomainEvent[] = [];
    for (const event of observed) {
      for (const module of input.registry.modules) {
        for (const observer of module.observers) {
          if (observer.on.includes(event.type)) followups.push(...observer.run(contextFor(state, module, input.matchConfig, rngs, () => allocate(module)), event));
        }
      }
    }
    for (const event of followups) {
      apply(event);
      emitted.push(event);
    }
    observed = followups;
    if (round === 7 && followups.length > 0) throw new Error(`OBSERVER_LOOP ${followups.map((event) => owner(event.type)).join(', ')}`);
  }
  const rng = Object.fromEntries([...rngs.entries()].map(([id, value]) => [id, value.serialise()]));
  if (nextEntity !== state.core.nextEntity || Object.entries(rng).some(([id, value]) => state.core.rng[id] !== value)) {
    const closed: DomainEvent = { type: 'core/tick-closed', payload: { rng, nextEntity } };
    apply(closed);
    emitted.push(closed);
  }
  const invalidState = findNonRuleInt(state, 'state');
  if (invalidState !== null) throw new Error(`NON_INTEGER state at ${invalidState}`);
  const record: TickRecord = { tick: state.core.tick, poses: (poseEvents[0]?.payload as { readonly poses?: readonly import('@game2/contracts').PoseSample[] } | undefined)?.poses ?? [], commands: accepted, events: emitted };
  return { state, record, rejections };
}

export function initialiseState(matchConfig: MatchConfig, registry: ModuleRegistry): MatchState {
  let state = initialMatchState(matchConfig, registry.modules.map((module) => module.id));
  const modules: Record<string, unknown> = {};
  for (const module of registry.modules) modules[module.id] = module.initialState({ matchConfig });
  state = { ...state, modules };
  const invalid = findNonRuleInt(state, 'state');
  if (invalid !== null) throw new Error(`NON_INTEGER state at ${invalid}`);
  return state;
}
