import type {
  Command,
  CoreState,
  DomainEvent,
  ExpeditionModule,
  InitContext,
  ModuleContext,
  ModuleId,
  PartyMemberId,
  Rejection,
  RuleInt,
  ZoneId,
} from '@game2/contracts';
import { isRuleInt } from '@game2/contracts';

// ============================================================================
// State
// ============================================================================

export type Phase = 'investigation' | 'escape' | 'ended';
export type Outcome = 'victory' | 'timeout' | 'none';

export interface MatchSimpleState {
  readonly phase: Phase;
  readonly outcome: Outcome;
  readonly startTick: RuleInt;
  readonly durationTicks: RuleInt;
  readonly objectivesCompleted: readonly string[];
  readonly treasureCarrier: PartyMemberId | null;
  readonly returnedToSpawn: boolean;
}

function int(value: number): RuleInt {
  return value as RuleInt;
}

// ============================================================================
// Module Definition
// ============================================================================

const MODULE_ID: ModuleId = 'match-simple' as ModuleId;
const MODULE_VERSION: RuleInt = int(1);

function initialState(context: InitContext): MatchSimpleState {
  const tuning = (context.matchConfig.tuning ?? {}) as Record<string, unknown>;
  const durationSeconds = (tuning['match-simple.durationSeconds'] ?? 900) as number; // 15 min default
  const tickRate = 60; // 60 Hz fixed tick
  const durationTicks = int(durationSeconds * tickRate);

  return {
    phase: 'investigation',
    outcome: 'none',
    startTick: int(0),
    durationTicks,
    objectivesCompleted: [],
    treasureCarrier: null,
    returnedToSpawn: false,
  };
}

// ============================================================================
// Commands
// ============================================================================

interface PickupTreasurePayload {
  readonly member: PartyMemberId;
}

interface ReturnToSpawnPayload {
  readonly member: PartyMemberId;
}

function validatePickupTreasure<S extends MatchSimpleState>(
  context: ModuleContext<S>,
  command: Command
): Rejection | null {
  if (context.self.phase === 'ended') {
    return { code: 'MATCH_ENDED', message: 'Match has ended', command };
  }
  if (context.self.treasureCarrier !== null) {
    return { code: 'TREASURE_ALREADY_CARRIED', message: 'Treasure already carried', command };
  }
  const payload = command.payload as PickupTreasurePayload;
  if (!isRuleInt((payload.member as unknown as number))) {
    return { code: 'INVALID_PAYLOAD', message: 'Member must be a string', command };
  }
  // Check member is in true-vault zone
  const memberZone = context.core.zoneOf[payload.member] as ZoneId | null;
  if (memberZone !== 'true-vault') {
    return { code: 'NOT_AT_TREASURE', message: 'Member not in true vault', command };
  }
  return null;
}

function pickupTreasureToEvents<S extends MatchSimpleState>(
  context: ModuleContext<S>,
  command: Command
): readonly DomainEvent[] {
  const payload = command.payload as PickupTreasurePayload;
  return [
    {
      type: 'match-simple/treasure-picked-up',
      payload: { member: payload.member },
      cause: { kind: 'command', by: command.actor },
    },
    {
      type: 'match-simple/phase-changed',
      payload: { from: context.self.phase, to: 'escape' as Phase },
      cause: { kind: 'command', by: command.actor },
    },
  ];
}

function validateReturnToSpawn<S extends MatchSimpleState>(
  context: ModuleContext<S>,
  command: Command
): Rejection | null {
  if (context.self.phase !== 'escape') {
    return { code: 'NOT_IN_ESCAPE_PHASE', message: 'Not in escape phase', command };
  }
  const payload = command.payload as ReturnToSpawnPayload;
  if (context.self.treasureCarrier !== payload.member) {
    return { code: 'NOT_TREASURE_CARRIER', message: 'Member not carrying treasure', command };
  }
  // Check member is in shipwreck-cove zone
  const memberZone = context.core.zoneOf[payload.member] as ZoneId | null;
  if (memberZone !== 'shipwreck-cove') {
    return { code: 'NOT_AT_SPAWN', message: 'Member not in shipwreck cove', command };
  }
  return null;
}

function returnToSpawnToEvents<S extends MatchSimpleState>(
  context: ModuleContext<S>,
  command: Command
): readonly DomainEvent[] {
  const payload = command.payload as ReturnToSpawnPayload;
  return [
    {
      type: 'match-simple/returned-to-spawn',
      payload: { member: payload.member },
      cause: { kind: 'command', by: command.actor },
    },
    {
      type: 'match-simple/match-ended',
      payload: { outcome: 'victory' as Outcome },
      cause: { kind: 'command', by: command.actor },
    },
  ];
}

// ============================================================================
// Reducers
// ============================================================================

function reduceObjectiveCompleted(state: MatchSimpleState, event: DomainEvent): MatchSimpleState {
  const payload = event.payload as { readonly objective: string };
  if (state.objectivesCompleted.includes(payload.objective)) return state;
  return { ...state, objectivesCompleted: [...state.objectivesCompleted, payload.objective] };
}

function reduceTreasurePickedUp(state: MatchSimpleState, event: DomainEvent): MatchSimpleState {
  const payload = event.payload as { readonly member: PartyMemberId };
  return { ...state, treasureCarrier: payload.member };
}

function reducePhaseChanged(state: MatchSimpleState, event: DomainEvent): MatchSimpleState {
  const payload = event.payload as { readonly from: Phase; readonly to: Phase };
  return { ...state, phase: payload.to };
}

function reduceReturnedToSpawn(state: MatchSimpleState, event: DomainEvent): MatchSimpleState {
  return { ...state, returnedToSpawn: true };
}

function reduceMatchEnded(state: MatchSimpleState, event: DomainEvent): MatchSimpleState {
  const payload = event.payload as { readonly outcome: Outcome };
  return { ...state, phase: 'ended', outcome: payload.outcome };
}

// ============================================================================
// Systems
// ============================================================================

function tickTimerSystem<S extends MatchSimpleState>(context: ModuleContext<S>): readonly DomainEvent[] {
  if (context.self.phase === 'ended') return [];
  
  const elapsed = context.tick - context.self.startTick;
  if (elapsed >= context.self.durationTicks) {
    return [
      {
        type: 'match-simple/match-ended',
        payload: { outcome: 'timeout' as Outcome },
        cause: { kind: 'system', by: 'timer' },
      },
    ];
  }
  
  return [];
}

// ============================================================================
// Observers
// ============================================================================

function observeObjectiveCompleted<S extends MatchSimpleState>(
  context: ModuleContext<S>,
  event: DomainEvent
): readonly DomainEvent[] {
  // When the shrine puzzle is solved, it's an objective completion
  // This could trigger phase changes in a fuller implementation
  return [];
}

// ============================================================================
// Module Export
// ============================================================================

export const matchSimpleModule: ExpeditionModule<MatchSimpleState> = {
  id: MODULE_ID,
  version: MODULE_VERSION,
  dependsOn: [],
  initialState,
  commands: {
    'pickup-treasure': {
      validate: validatePickupTreasure,
      toEvents: pickupTreasureToEvents,
    },
    'return-to-spawn': {
      validate: validateReturnToSpawn,
      toEvents: returnToSpawnToEvents,
    },
  },
  reducers: {
    'match-simple/objective-completed': reduceObjectiveCompleted,
    'match-simple/treasure-picked-up': reduceTreasurePickedUp,
    'match-simple/phase-changed': reducePhaseChanged,
    'match-simple/returned-to-spawn': reduceReturnedToSpawn,
    'match-simple/match-ended': reduceMatchEnded,
  },
  systems: [
    {
      name: 'timer',
      order: int(100),
      period: int(60), // Check every second (60 ticks at 60Hz)
      phase: int(0),
      run: tickTimerSystem,
    },
  ],
  observers: [
    {
      on: ['match-simple/objective-completed'],
      run: observeObjectiveCompleted,
    },
  ],
  queries: {
    getPhase: (state: MatchSimpleState) => state.phase,
    getOutcome: (state: MatchSimpleState) => state.outcome,
    getElapsedTicks: (state: MatchSimpleState, currentTick: RuleInt) => currentTick - state.startTick,
    getRemainingTicks: (state: MatchSimpleState, currentTick: RuleInt) => 
      Math.max(0, state.durationTicks - (currentTick - state.startTick)),
    getTreasureCarrier: (state: MatchSimpleState) => state.treasureCarrier,
  },
};
