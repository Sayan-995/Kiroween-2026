import type { ActorFeed, ActorSnapshot, HitReport, PlayerState } from '@game2/contracts';
import type { FormSpec } from '@game2/sim';
import { describe, expect, it } from 'vitest';
import { createDiveAttack } from './dive-attack.js';
const EAGLE = { heightMeters: 0.8, dive: { damage: 50, radius: 2.5 } } as FormSpec;
const at = (x: number, y = 0): PlayerState => ({ position: { x, y, z: 0 } }) as PlayerState;
const actor = (id: string, x: number, y = 0, alive = true): ActorSnapshot => ({ id, position: { x, y, z: 0 }, alive }) as ActorSnapshot;
function setup(): { sim: { form: string; diveActive: boolean }; hits: HitReport[]; step: (x?: number) => ReturnType<ReturnType<typeof createDiveAttack>['step']> } {
  const sim = { form: 'eagle', diveActive: false };
  const hits: HitReport[] = [];
  const snapshots = [actor('me', 0), actor('near', 2), actor('far', 3), actor('dead', 1, 0, false), actor('above', 1, 5)];
  const feed = { reportHit: (hit: HitReport) => (hits.push(hit), { accepted: true }) } as unknown as ActorFeed;
  const dive = createDiveAttack({
    sim,
    registry: { spec: (id) => (id === 'eagle' ? EAGLE : ({ heightMeters: 1.8 } as FormSpec)) },
    actors: () => ({ snapshots: () => snapshots, feed: () => feed }),
    selfId: 'me',
  });
  return { sim, hits, step: (x = 0) => dive.step(at(x)) };
}
describe('dive attack', () => {
  it('hurts the living characters within the radius of where the dive ends, once per dive', () => {
    const { sim, hits, step } = setup();
    sim.diveActive = true;
    expect(step()).toBeUndefined();
    expect(hits).toEqual([]);
    sim.diveActive = false;
    expect(step()).toEqual({ x: 0, y: 0, z: 0 });
    expect(step()).toBeUndefined();
    expect(hits).toEqual([{ shooter: 'me', target: 'near', part: 'body', damage: 50, distanceMeters: 0 }]);
  });
  it('a dive ended by a change of form hurts no one', () => {
    const { sim, hits, step } = setup();
    sim.diveActive = true;
    step();
    sim.diveActive = false;
    sim.form = 'soldier';
    expect(step()).toBeUndefined();
    expect(hits).toEqual([]);
  });
});
