import type { ActorFeed, ActorSnapshot, HitReport, PlayerState, RayHit, Vec3 } from '@game2/contracts';
import type { FormedPlayerSim, FormRegistry, FormSpec } from '@game2/sim';
import { describe, expect, it } from 'vitest';
import type { ActorRegistry } from '../actors/actor-registry.js';
import { createBiteAttack } from './bite-attack.js';

const HITBOXES = {
  snake: { bodyRadius: 0.35, bodyBottom: 0, bodyTop: 0.45, headCenter: 0.62, headRadius: 0.14 },
  soldier: { bodyRadius: 0.3, bodyBottom: 0.3, bodyTop: 1.4, headCenter: 1.62, headRadius: 0.13 },
};
const SNAKE = {
  heightMeters: 0.8,
  ground: { sprintSpeed: 5 },
  bite: { damage: 10, venomPerSecond: 5, lungeSeconds: 0.35, reach: 1.1, heightRatio: 0.3 },
} as unknown as FormSpec;
const at = (z: number): PlayerState => ({ position: { x: 0, y: 0, z } }) as PlayerState;
const actor = (id: string, form: 'snake' | 'soldier', x: number, z: number): ActorSnapshot =>
  ({ id, form, position: { x, y: 0, z }, alive: true, height: form === 'snake' ? 0.8 : 1.8 }) as unknown as ActorSnapshot;

function setup(others: ActorSnapshot[], wallAt?: number) {
  const hits: HitReport[] = [];
  const contacts: string[] = [];
  const sim = { form: 'snake', biteDirection: { x: 0, y: 0, z: -1 } as Vec3 | undefined, biteAim: undefined, endBite: () => (sim.biteDirection = undefined) };
  const snapshots = [actor('me', 'snake', 0, 0), ...others];
  const feed = { reportHit: (hit: HitReport) => (hits.push(hit), { accepted: true }) } as unknown as ActorFeed;
  const bite = createBiteAttack({
    sim: sim as unknown as FormedPlayerSim,
    registry: { spec: () => SNAKE, hitboxFor: (id: string) => HITBOXES[id as 'snake'] } as unknown as FormRegistry,
    actors: () => ({ snapshots: () => snapshots, feed: () => feed }) as unknown as ActorRegistry,
    selfId: 'me',
    // A wall across the path at z = wallAt.
    world: { raycast: (o: Vec3, d: Vec3, max: number): RayHit | null => (wallAt !== undefined && d.z < 0 && (o.z - wallAt) / -d.z <= max ? ({} as RayHit) : null) },
    onContact: (target) => contacts.push(target),
  });
  return { sim, hits, contacts, bite };
}

describe('bite attack', () => {
  it('reaches a snake a little off the line, once', () => {
    // The body capsule alone (0.155 m wide at this size) would miss a snake 0.25 m to the side.
    const { hits, contacts, bite } = setup([actor('other', 'snake', 0.25, -1)]);
    bite.step(at(0), at(0));
    bite.step(at(0), at(0));
    expect(contacts).toEqual(['other']);
    expect(hits.map((h) => h.target)).toEqual(['other']);
  });
  it('reaches a soldier and misses whoever is out of reach or to the side', () => {
    const { hits, bite } = setup([actor('far', 'soldier', 0, -3), actor('side', 'soldier', 1, -0.5), actor('soldier', 'soldier', 0, -0.9)]);
    bite.step(at(0), at(0));
    expect(hits.map((h) => h.target)).toEqual(['soldier']);
  });
  it('does not bite through a wall, and the preview agrees', () => {
    const { hits, bite } = setup([actor('other', 'snake', 0, -1)], -0.5);
    expect(bite.preview({ x: 0, y: 0, z: 0 }, 0)).toBeUndefined();
    bite.step(at(0), at(0));
    expect(hits).toEqual([]);
  });
  it('does nothing outside the dart', () => {
    const { sim, hits, bite } = setup([actor('other', 'snake', 0, -1)]);
    sim.biteDirection = undefined;
    bite.step(at(0), at(0));
    expect(hits).toEqual([]);
  });
});
