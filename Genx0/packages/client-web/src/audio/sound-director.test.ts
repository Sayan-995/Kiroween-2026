import type { InputFrame, PlayerState } from '@game2/contracts';
import { describe, expect, it } from 'vitest';
import { createSoundDirector } from './sound-director.js';
import type { SoundDirector, SoundStep } from './sound-director.js';
import type { LoopId, OneShotId } from './sound-cues.js';
import type { OneShotOptions, SoundPlayer } from './sound-player.js';

interface Played {
  readonly id: OneShotId;
  readonly options: OneShotOptions | undefined;
}

function fakePlayer(): {
  readonly player: SoundPlayer;
  readonly played: Played[];
  readonly loops: Map<LoopId, boolean>;
  readonly rates: Map<LoopId, number | undefined>;
} {
  const played: Played[] = [];
  const loops = new Map<LoopId, boolean>();
  const rates = new Map<LoopId, number | undefined>();
  const player: SoundPlayer = {
    playOneShot: (id, options) => void played.push({ id, options }),
    setLoop: (id, active, rate) => {
      loops.set(id, active);
      rates.set(id, rate);
    },
    setEmitterLoop: () => undefined,
    stopEmitter: () => undefined,
    setMuted: () => undefined,
    setVolume: () => undefined,
    resume: () => undefined,
    suspend: () => undefined,
    dispose: () => undefined,
  };
  return { player, played, loops, rates };
}

const STEP_SECONDS = 1 / 60;
const IDLE: InputFrame = { moveX: 0, moveZ: 0, jump: false, yaw: 0, sprint: false, fire: false, reload: false, aim: false, pitch: 0, transform: false };
const RUN: InputFrame = { ...IDLE, moveZ: 1 };
const SPRINT: InputFrame = { ...RUN, sprint: true };

function player(overrides: Partial<{ grounded: boolean; vx: number; vy: number; respawns: number }> = {}): PlayerState {
  return {
    tick: 0,
    position: { x: 0, y: 0, z: 0 },
    velocity: { x: overrides.vx ?? 0, y: overrides.vy ?? 0, z: 0 },
    grounded: overrides.grounded ?? true,
    respawns: overrides.respawns ?? 0,
  };
}

function setup(): {
  director: SoundDirector;
  played: Played[];
  loops: Map<LoopId, boolean>;
  rates: Map<LoopId, number | undefined>;
  step: (s: Partial<SoundStep>) => void;
} {
  const { player: sound, played, loops, rates } = fakePlayer();
  const director = createSoundDirector({ player: sound, stepSeconds: STEP_SECONDS, reloadSeconds: 3.75, walkSpeed: 5, sprintSpeed: 8.5 });
  let last: PlayerState = player();
  const step = (s: Partial<SoundStep>): void => {
    const current = s.current ?? last;
    director.step({ previous: s.previous ?? last, current, frame: s.frame ?? IDLE, weaponEvents: s.weaponEvents ?? [], form: s.form ?? 'soldier', motion: s.motion ?? '' });
    last = current;
  };
  return { director, played, loops, rates, step };
}

/** Lets the game start: the first touchdown after spawning is ignored. */
function landFirstTime(step: (s: Partial<SoundStep>) => void): void {
  step({ previous: player({ grounded: false, vy: -8 }), current: player() });
}

/** Stays in the air for `seconds`, falling at `fallSpeed`, then touches down. */
function jumpAndLand(step: (s: Partial<SoundStep>) => void, seconds: number, fallSpeed: number): void {
  step({ previous: player(), current: player({ grounded: false, vy: 7 }) });
  const airSteps = Math.round(seconds / STEP_SECONDS);
  for (let i = 0; i < airSteps; i += 1) step({ current: player({ grounded: false, vy: -fallSpeed }) });
  step({ current: player() });
}

describe('weapon sounds', () => {
  it('plays one shot sound per shot event', () => {
    const { played, step } = setup();
    step({ weaponEvents: ['shot'] });
    step({});
    step({ weaponEvents: ['shot'] });
    expect(played.map((p) => p.id)).toEqual(['shot', 'shot']);
  });

  it('plays the reload at the start and the clicks so that they end with the reload', () => {
    const { played, step } = setup();
    step({ weaponEvents: ['reload-start'] });
    expect(played[0]).toEqual({ id: 'reload', options: undefined });
    expect(played[1]?.id).toBe('reloadBolt');
    expect(played[1]?.options?.delaySeconds).toBeCloseTo(3.75 - 0.8, 5);
  });

  it('stays silent for dry fire and reload end', () => {
    const { played, step } = setup();
    step({ weaponEvents: ['dry-fire', 'reload-end'] });
    expect(played).toEqual([]);
  });
});

describe('footsteps', () => {
  it('walks on the ground when moving, and stops when standing still', () => {
    const { loops, step } = setup();
    step({ current: player({ vx: 5 }), frame: RUN });
    expect([loops.get('walk'), loops.get('sprint')]).toEqual([true, false]);
    step({ current: player({ vx: 0 }), frame: IDLE });
    expect([loops.get('walk'), loops.get('sprint')]).toEqual([false, false]);
  });

  it('switches to the sprint steps when sprinting', () => {
    const { loops, step } = setup();
    step({ current: player({ vx: 8.5 }), frame: SPRINT });
    expect([loops.get('walk'), loops.get('sprint')]).toEqual([false, true]);
  });

  it('plays the steps at normal speed at full speed and slower when the player is slowed, for example climbing', () => {
    const { rates, step } = setup();
    step({ current: player({ vx: 5 }), frame: RUN });
    expect(rates.get('walk')).toBe(1);
    step({ current: player({ vx: 3 }), frame: RUN });
    expect(rates.get('walk')).toBeCloseTo(0.6, 5);
    step({ current: player({ vx: 4 }), frame: RUN });
    expect(rates.get('walk')).toBeCloseTo(0.8, 5);
  });

  it('keeps the step speed between 0.6 and 1.1 of normal', () => {
    const { rates, step } = setup();
    step({ current: player({ vx: 0.8 }), frame: RUN });
    expect(rates.get('walk')).toBe(0.6);
    step({ current: player({ vx: 9 }), frame: RUN });
    expect(rates.get('walk')).toBe(1.1);
  });

  it('measures sprint steps against the sprint speed', () => {
    const { rates, step } = setup();
    step({ current: player({ vx: 8.5 }), frame: SPRINT });
    expect(rates.get('sprint')).toBe(1);
    step({ current: player({ vx: 6.8 }), frame: SPRINT });
    expect(rates.get('sprint')).toBeCloseTo(0.8, 5);
  });

  it('is silent in the air', () => {
    const { loops, step } = setup();
    step({ current: player({ vx: 8.5, grounded: false, vy: 3 }), frame: SPRINT });
    expect([loops.get('walk'), loops.get('sprint')]).toEqual([false, false]);
  });
});

describe('jump and landing', () => {
  it('plays the jump sound when leaving the ground upward, not when walking off a ledge', () => {
    const { played, step } = setup();
    step({ current: player({ grounded: false, vy: 7 }) });
    expect(played.map((p) => p.id)).toEqual(['jump']);
    step({ current: player() });
    step({ current: player({ grounded: false, vy: -0.4 }) });
    expect(played.map((p) => p.id)).toEqual(['jump']);
  });

  it('ignores the first touchdown after the game starts', () => {
    const { played, step } = setup();
    step({ current: player({ grounded: false, vy: -8 }) });
    for (let i = 0; i < 60; i += 1) step({ current: player({ grounded: false, vy: -8 }) });
    step({ current: player() });
    expect(played).toEqual([]);
  });

  it('plays a landing that gets louder with the fall speed', () => {
    const { played, step } = setup();
    landFirstTime(step);
    jumpAndLand(step, 0.6, 7);
    jumpAndLand(step, 1.5, 30);
    const lands = played.filter((p) => p.id === 'land');
    expect(lands).toHaveLength(2);
    expect(lands[0]?.options?.volume).toBeCloseTo(7 / 12, 5);
    expect(lands[1]?.options?.volume).toBe(1);
  });

  it('ignores short hops and tiny falls', () => {
    const { played, step } = setup();
    landFirstTime(step);
    jumpAndLand(step, 0.05, 7);
    jumpAndLand(step, 0.6, 1);
    expect(played.filter((p) => p.id === 'land')).toEqual([]);
  });

  it('ignores the touchdown after a respawn', () => {
    const { played, step } = setup();
    landFirstTime(step);
    step({ current: player({ grounded: false, vy: -40 }) });
    step({ current: player({ grounded: false, respawns: 1 }) });
    for (let i = 0; i < 60; i += 1) step({ current: player({ grounded: false, vy: -8, respawns: 1 }) });
    step({ current: player({ respawns: 1 }) });
    expect(played.filter((p) => p.id === 'land')).toEqual([]);
  });
});

describe('eagle', () => {
  const eagle = (motion: string, state: PlayerState = player({ grounded: false })): Partial<SoundStep> => ({ form: 'eagle', motion, current: state });
  it('beats its wings while taking off and flapping, in time with the flap animation', () => {
    const { loops, rates, step } = setup();
    for (const motion of ['takeoff', 'flap']) {
      step(eagle(motion));
      expect([loops.get('wings'), loops.get('glide')]).toEqual([true, false]);
      expect(rates.get('wings')).toBeCloseTo(0.687 / 0.8, 5);
    }
  });
  it('plays the wind while gliding and diving, and nothing on the ground', () => {
    const { loops, step } = setup();
    for (const motion of ['glide', 'dive']) {
      step(eagle(motion));
      expect([loops.get('wings'), loops.get('glide')]).toEqual([false, true]);
    }
    step(eagle('stand', player()));
    expect([loops.get('wings'), loops.get('glide')]).toEqual([false, false]);
  });
  it('cries when the player becomes the eagle and when a dive starts, not when the game starts as one', () => {
    const { played, step } = setup();
    step(eagle('glide'));
    expect(played).toEqual([]);
    step({ form: 'soldier' });
    step(eagle('flap'));
    expect(played.map((p) => p.id)).toEqual(['eagleCry']);
    step(eagle('dive'));
    step(eagle('dive'));
    step(eagle('glide'));
    expect(played.map((p) => p.id)).toEqual(['eagleCry', 'eagleCry']);
  });
  it('makes none of the soldier sounds', () => {
    const { played, loops, step } = setup();
    landFirstTime(step);
    step({ ...eagle('walk', player({ vx: 4 })), frame: SPRINT });
    expect([loops.get('walk'), loops.get('sprint')]).toEqual([false, false]);
    step(eagle('takeoff', player({ grounded: false, vy: 5 })));
    for (let i = 0; i < 60; i += 1) step(eagle('flap', player({ grounded: false, vy: -8 })));
    step(eagle('stand', player()));
    // The one cry is the change into the eagle.
    expect(played.map((p) => p.id)).toEqual(['eagleCry']);
  });
});
