import type { PhysicsWorld, RayHit, Vec3 } from '@game2/contracts';
import { describe, expect, it } from 'vitest';
import { predictLanding } from './charged-jump.js';

/** Ground at y = slope * x: flat when slope is 0. */
const ground = (slope: number): Pick<PhysicsWorld, 'raycast'> => ({
  raycast(origin: Vec3, direction: Vec3, maxDistance: number): RayHit | null {
    const above = (p: Vec3): number => p.y - slope * p.x;
    const start = above(origin);
    const rate = direction.y - slope * direction.x;
    if (start < 0 || rate >= 0) return null;
    const distance = start / -rate;
    if (distance > maxDistance) return null;
    return { distance, point: { x: origin.x + direction.x * distance, y: origin.y + direction.y * distance, z: origin.z + direction.z * distance }, normal: { x: -slope, y: 1, z: 0 } };
  },
});

describe('predictLanding', () => {
  it('lands where the arc meets flat ground', () => {
    // 12 m/s up at gravity 12: 2 s in the air, so 8 m/s forward covers 16 m.
    const hit = predictLanding(ground(0), { x: 0, y: 0, z: 0 }, { x: 8, y: 12, z: 0 }, 12);
    expect(hit?.point.x).toBeCloseTo(16, 0);
    expect(hit?.point.y).toBeCloseTo(0, 5);
    expect(hit?.seconds).toBeCloseTo(2, 1);
  });

  it('comes up short by what the air control takes away', () => {
    // Slowing at 1 m/s² for 2 s takes 2 m/s off: on average 1 m/s less, so 2 m short.
    const hit = predictLanding(ground(0), { x: 0, y: 0, z: 0 }, { x: 8, y: 12, z: 0 }, 12, 1);
    expect(hit?.point.x).toBeCloseTo(14, 0);
  });

  it('lands sooner on ground that rises ahead', () => {
    const hit = predictLanding(ground(0.2), { x: 0, y: 0, z: 0 }, { x: 8, y: 12, z: 0 }, 12);
    expect(hit?.point.x).toBeLessThan(15);
    expect(hit?.point.x).toBeGreaterThan(5);
  });

  it('finds nothing when there is no ground', () => {
    expect(predictLanding({ raycast: () => null }, { x: 0, y: 0, z: 0 }, { x: 8, y: 12, z: 0 }, 12)).toBeNull();
  });
});
