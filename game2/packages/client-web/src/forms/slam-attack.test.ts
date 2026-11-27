import type { ActorFeed, ActorSnapshot, HitReport, PlayerState } from '@game2/contracts';
import type { FormSpec } from '@game2/sim';
import { describe, expect, it } from 'vitest';
import { createSlamAttack } from './slam-attack.js';

const KONG = { heightMeters: 2.2, slam: { damage: 40, radius: 3 } } as FormSpec;
const at = (x: number, y = 0): PlayerState => ({ position: { x, y, z: 0 } }) as PlayerState;
const actor = (id: string, x: number, y = 0, alive = true): ActorSnapshot => ({ id, position: { x, y, z: 0 }, alive }) as ActorSnapshot;

function setup(form = 'kong', hurts = true): { sim: { form: string; motion: string }; hits: HitReport[]; step: () => boolean } {
  const sim = { form, motion: 'stand' };
  const hits: HitReport[] = [];
  const snapshots = [actor('me', 0), actor('near', 2.5), actor('far', 3.5), actor('dead', 1, 0, false), actor('above', 1, 5)];
  const feed = { reportHit: (hit: HitReport) => (hits.push(hit), { accepted: true }) } as unknown as ActorFeed;
  const slam = createSlamAttack({
    sim,
    registry: { spec: (id) => (id === 'kong' ? KONG : ({ heightMeters: 1.8 } as FormSpec)) },
    actors: () => ({ snapshots: () => snapshots, feed: () => feed }),
    selfId: 'me',
    hurts,
  });
  return { sim, hits, step: () => slam.step(at(0)) };
}

describe('slam attack', () => {
  it('hits the living characters within the radius once per landing', () => {
    const { sim, hits, step } = setup();
    expect(step()).toBe(false);
    sim.motion = 'leapLand';
    expect(step()).toBe(true);
    expect(step()).toBe(false);
    expect(hits).toEqual([{ shooter: 'me', target: 'near', part: 'body', damage: 40, distanceMeters: 0 }]);
    sim.motion = 'stand';
    step();
    sim.motion = 'leapLand';
    step();
    expect(hits.map((h) => h.target)).toEqual(['near', 'near']);
  });

  it('the plain jump lands without a slam', () => {
    const { sim, hits, step } = setup();
    sim.motion = 'land';
    expect(step()).toBe(false);
    expect(hits).toEqual([]);
  });
  it('does nothing for a form without a slam', () => {
    const { sim, hits, step } = setup('soldier');
    sim.motion = 'leapLand';
    expect(step()).toBe(false);
    expect(hits).toEqual([]);
  });

  it('reports the landing but hurts nobody where form attacks are off', () => {
    const { sim, hits, step } = setup('kong', false);
    sim.motion = 'leapLand';
    expect(step()).toBe(true);
    expect(hits).toEqual([]);
  });
});
