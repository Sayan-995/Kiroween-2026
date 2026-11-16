import { describe, it, expect } from 'vitest';
import { matchSimpleModule } from '../src/index.js';
import { createMockContext } from '../src/test-helpers.js';
import type { Command, PartyMemberId, RuleInt } from '@game2/contracts';

function int(value: number): RuleInt {
  return value as RuleInt;
}

describe('match-simple module', () => {
  it('initializes with investigation phase', () => {
    const state = matchSimpleModule.initialState({
      matchConfig: {
        seed: int(42),
        partySize: int(1),
        party: [{ id: 'p1' as PartyMemberId, kind: 'human', role: 'explorer' }],
        modules: [],
        zoneConfigVersion: int(1),
      },
    });

    expect(state.phase).toBe('investigation');
    expect(state.outcome).toBe('none');
    expect(state.durationTicks).toBe(54000); // 15 min * 60 Hz
  });

  it('uses custom duration from tuning', () => {
    const state = matchSimpleModule.initialState({
      matchConfig: {
        seed: int(42),
        partySize: int(1),
        party: [{ id: 'p1' as PartyMemberId, kind: 'human', role: 'explorer' }],
        modules: [],
        zoneConfigVersion: int(1),
        tuning: { 'match-simple.durationSeconds': 60 }, // 1 minute
      },
    });

    expect(state.durationTicks).toBe(3600); // 60 sec * 60 Hz
  });

  it('rejects treasure pickup when not in true-vault zone', () => {
    const context = createMockContext({
      zoneOf: { p1: 'shipwreck-cove' },
    });
    const command: Command = {
      type: 'match-simple/pickup-treasure',
      actor: 'p1' as PartyMemberId,
      payload: { member: 'p1' as PartyMemberId },
    };

    const rejection = matchSimpleModule.commands['pickup-treasure'].validate(context, command);
    expect(rejection).not.toBeNull();
    expect(rejection?.code).toBe('NOT_AT_TREASURE');
  });

  it('accepts treasure pickup in true-vault zone', () => {
    const context = createMockContext({
      zoneOf: { p1: 'true-vault' },
    });
    const command: Command = {
      type: 'match-simple/pickup-treasure',
      actor: 'p1' as PartyMemberId,
      payload: { member: 'p1' as PartyMemberId },
    };

    const rejection = matchSimpleModule.commands['pickup-treasure'].validate(context, command);
    expect(rejection).toBeNull();
    
    const events = matchSimpleModule.commands['pickup-treasure'].toEvents(context, command);
    expect(events).toHaveLength(2);
    expect(events[0].type).toBe('match-simple/treasure-picked-up');
    expect(events[1].type).toBe('match-simple/phase-changed');
  });

  it('rejects return-to-spawn when not carrying treasure', () => {
    const context = createMockContext({
      self: { phase: 'escape', treasureCarrier: null },
      zoneOf: { p1: 'shipwreck-cove' },
    });
    const command: Command = {
      type: 'match-simple/return-to-spawn',
      actor: 'p1' as PartyMemberId,
      payload: { member: 'p1' as PartyMemberId },
    };

    const rejection = matchSimpleModule.commands['return-to-spawn'].validate(context, command);
    expect(rejection).not.toBeNull();
    expect(rejection?.code).toBe('NOT_TREASURE_CARRIER');
  });

  it('accepts return-to-spawn when carrying treasure in shipwreck-cove', () => {
    const context = createMockContext({
      self: { phase: 'escape', treasureCarrier: 'p1' as PartyMemberId },
      zoneOf: { p1: 'shipwreck-cove' },
    });
    const command: Command = {
      type: 'match-simple/return-to-spawn',
      actor: 'p1' as PartyMemberId,
      payload: { member: 'p1' as PartyMemberId },
    };

    const rejection = matchSimpleModule.commands['return-to-spawn'].validate(context, command);
    expect(rejection).toBeNull();

    const events = matchSimpleModule.commands['return-to-spawn'].toEvents(context, command);
    expect(events).toHaveLength(2);
    expect(events[0].type).toBe('match-simple/returned-to-spawn');
    expect(events[1].type).toBe('match-simple/match-ended');
    expect((events[1].payload as any).outcome).toBe('victory');
  });

  it('emits timeout event when duration exceeded', () => {
    const context = createMockContext({
      tick: int(54001), // Just over 15 minutes
      self: { startTick: int(0), durationTicks: int(54000) },
    });

    const events = matchSimpleModule.systems[0].run(context);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('match-simple/match-ended');
    expect((events[0].payload as any).outcome).toBe('timeout');
  });

  it('does not emit timeout before duration exceeded', () => {
    const context = createMockContext({
      tick: int(53999),
      self: { startTick: int(0), durationTicks: int(54000) },
    });

    const events = matchSimpleModule.systems[0].run(context);
    expect(events).toHaveLength(0);
  });

  it('reduces treasure-picked-up event', () => {
    let state = matchSimpleModule.initialState({
      matchConfig: {
        seed: int(42),
        partySize: int(1),
        party: [{ id: 'p1' as PartyMemberId, kind: 'human', role: 'explorer' }],
        modules: [],
        zoneConfigVersion: int(1),
      },
    });

    state = matchSimpleModule.reducers['match-simple/treasure-picked-up'](state, {
      type: 'match-simple/treasure-picked-up',
      payload: { member: 'p1' as PartyMemberId },
    });

    expect(state.treasureCarrier).toBe('p1');
  });

  it('reduces phase-changed event', () => {
    let state = matchSimpleModule.initialState({
      matchConfig: {
        seed: int(42),
        partySize: int(1),
        party: [{ id: 'p1' as PartyMemberId, kind: 'human', role: 'explorer' }],
        modules: [],
        zoneConfigVersion: int(1),
      },
    });

    state = matchSimpleModule.reducers['match-simple/phase-changed'](state, {
      type: 'match-simple/phase-changed',
      payload: { from: 'investigation', to: 'escape' },
    });

    expect(state.phase).toBe('escape');
  });

  it('reduces match-ended event', () => {
    let state = matchSimpleModule.initialState({
      matchConfig: {
        seed: int(42),
        partySize: int(1),
        party: [{ id: 'p1' as PartyMemberId, kind: 'human', role: 'explorer' }],
        modules: [],
        zoneConfigVersion: int(1),
      },
    });

    state = matchSimpleModule.reducers['match-simple/match-ended'](state, {
      type: 'match-simple/match-ended',
      payload: { outcome: 'victory' },
    });

    expect(state.phase).toBe('ended');
    expect(state.outcome).toBe('victory');
  });
});
