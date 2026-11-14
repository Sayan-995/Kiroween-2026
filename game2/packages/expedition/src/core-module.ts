import type { CoreState, DomainEvent, MatchConfig, ModuleId, PartyMemberId, PoseSample, RecordedPoseSample, RuleInt, ZoneConfig, ZoneId } from '@game2/contracts';
import { isRuleInt } from '@game2/contracts';
import { createModuleRng } from './rng.js';
import { pointInPolygon, type PolygonPoint } from './int-math.js';

export interface MatchState {
  readonly core: CoreState;
  readonly modules: Readonly<Record<string, unknown>>;
}

function int(value: number): RuleInt {
  return value as RuleInt;
}

function initialRng(config: MatchConfig, modules: readonly ModuleId[]): Readonly<Record<string, string>> {
  const states: Record<string, string> = {};
  for (const id of modules) states[id] = createModuleRng(config.seed, id).serialise();
  return states;
}

export function initialMatchState(config: MatchConfig, modules: readonly ModuleId[]): MatchState {
  return {
    core: {
      tick: int(0),
      nextEntity: int(0),
      party: config.party.map((member) => ({ id: member.id, kind: member.kind, role: member.role })),
      poses: {},
      zoneOf: {},
      rng: initialRng(config, modules),
    },
    modules: {},
  };
}

export function zoneAt(config: ZoneConfig, pose: PoseSample): ZoneId | null {
  for (const zone of config.zones) {
    if (pointInPolygon([pose.feet.x, pose.feet.z], zone.polygon as unknown as readonly PolygonPoint[])) return zone.id;
  }
  return null;
}

export function recordPoses(state: MatchState, poses: readonly PoseSample[], zoneConfig: ZoneConfig): readonly DomainEvent[] {
  const supplied = new Map<PartyMemberId, PoseSample>();
  for (const pose of poses) supplied.set(pose.member, pose);
  const recorded: RecordedPoseSample[] = [];
  const events: DomainEvent[] = [];
  for (const member of state.core.party) {
    if (member.kind !== 'human') continue;
    const fresh = supplied.get(member.id as PartyMemberId);
    const prior = state.core.poses[member.id] as RecordedPoseSample | undefined;
    const fallback: PoseSample = prior === undefined ? {
      member: member.id as PartyMemberId,
      feet: { x: int(0), y: int(0), z: int(0) }, yaw: int(0), grounded: false, speedCmPerS: int(0), sprint: false, slowWalk: false,
    } : prior;
    const pose = fresh ?? fallback;
    const sample = { ...pose, stale: fresh === undefined };
    recorded.push(sample);
    const previousZone = (state.core.zoneOf[member.id] ?? null) as ZoneId | null;
    const nextZone = zoneAt(zoneConfig, pose);
    if (previousZone !== nextZone) {
      if (previousZone !== null) events.push({ type: 'core/zone-left', payload: { member: member.id, zone: previousZone } });
      if (nextZone !== null) events.push({ type: 'core/zone-entered', payload: { member: member.id, zone: nextZone } });
    }
  }
  return [{ type: 'core/poses-recorded', payload: { tick: state.core.tick + 1, poses: recorded } }, ...events];
}

export function reduceCore(state: CoreState, event: DomainEvent): CoreState {
  if (event.type === 'core/poses-recorded') {
    const payload = event.payload as { readonly tick: RuleInt; readonly poses: readonly RecordedPoseSample[] };
    const poses: Record<string, RecordedPoseSample> = {};
    for (const pose of payload.poses) poses[pose.member] = pose;
    return { ...state, tick: payload.tick, poses };
  }
  if (event.type === 'core/zone-entered') {
    const payload = event.payload as { readonly member: string; readonly zone: string };
    return { ...state, zoneOf: { ...state.zoneOf, [payload.member]: payload.zone } };
  }
  if (event.type === 'core/zone-left') {
    const payload = event.payload as { readonly member: string };
    return { ...state, zoneOf: { ...state.zoneOf, [payload.member]: null } };
  }
  if (event.type === 'core/tick-closed') {
    const payload = event.payload as { readonly rng: Readonly<Record<string, string>>; readonly nextEntity: RuleInt };
    return { ...state, rng: payload.rng, nextEntity: payload.nextEntity };
  }
  if (event.type === 'core/weapon-action') return state;
  throw new Error(`Unknown core event ${event.type}`);
}

export function isCoreEvent(type: string): boolean {
  return type === 'core/poses-recorded' || type === 'core/zone-entered' || type === 'core/zone-left' || type === 'core/tick-closed' || type === 'core/weapon-action';
}

export function isCoreCommand(type: string): boolean {
  return type === 'core/weapon-action';
}

export function coreStateHasIntegers(state: CoreState): boolean {
  return isRuleInt(state.tick) && isRuleInt(state.nextEntity);
}
