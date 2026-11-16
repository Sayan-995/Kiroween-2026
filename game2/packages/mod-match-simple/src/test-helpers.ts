import type { ModuleContext, RuleInt, CoreState, PartyMemberId, ModuleId } from '@game2/contracts';
import type { MatchSimpleState } from './index.js';

function int(value: number): RuleInt {
  return value as RuleInt;
}

export function createMockContext(overrides: {
  tick?: RuleInt;
  self?: Partial<MatchSimpleState>;
  zoneOf?: Record<string, string | null>;
}): ModuleContext<MatchSimpleState> {
  const defaultSelf: MatchSimpleState = {
    phase: 'investigation',
    outcome: 'none',
    startTick: int(0),
    durationTicks: int(54000), // 15 min at 60Hz
    objectivesCompleted: [],
    treasureCarrier: null,
    returnedToSpawn: false,
    ...overrides.self,
  };

  const defaultCore: CoreState = {
    tick: overrides.tick ?? int(0),
    nextEntity: int(0),
    party: [{ id: 'p1', kind: 'human', role: 'explorer' }],
    poses: {},
    zoneOf: overrides.zoneOf ?? {},
    rng: {},
  };

  return {
    tick: overrides.tick ?? int(0),
    self: defaultSelf as Readonly<MatchSimpleState>,
    core: defaultCore,
    read: <T>(moduleId: ModuleId) => ({} as Readonly<T>),
    rng: {
      int: (min: number, max: number) => min,
      serialise: () => '',
    },
    newEntityId: () => 'entity:0' as any,
    config: {},
  };
}
