import { describe, expect, it } from 'vitest';
import type { Line, Mesh } from 'three';
import { createImpactEffects } from './impact-effects.js';
import { createShotTracers } from './shot-tracers.js';

describe('shot tracers', () => {
  it('copies the start point, so changing the caller object later does not move the streak', () => {
    const tracers = createShotTracers();
    const from = { x: 0, y: 0, z: 0 };
    tracers.spawn(from, { x: 0, y: 0, z: -100 }, 0);
    from.x = 50;
    tracers.update(0.1);
    const line = tracers.root.children[0] as Line;
    const positions = line.geometry.getAttribute('position');
    expect(positions.getX(1)).toBe(0);
    expect(positions.getZ(1)).toBeCloseTo(-45, 5);
  });

  it('reuses the oldest slot and keeps the same number of lines', () => {
    const tracers = createShotTracers();
    for (let i = 0; i < 100; i += 1) tracers.spawn({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -10 }, i);
    expect(tracers.root.children).toHaveLength(32);
  });

  it('hides a streak once it has arrived and lingered', () => {
    const tracers = createShotTracers();
    tracers.spawn({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -9 }, 0);
    tracers.update(1);
    expect((tracers.root.children[0] as Line).visible).toBe(false);
  });
});

describe('impact marks', () => {
  it('reuses a fixed pool and hides marks after their lifetime', () => {
    const impacts = createImpactEffects();
    const count = impacts.root.children.length;
    for (let i = 0; i < count * 2; i += 1) impacts.spawn({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, 0);
    expect(impacts.root.children).toHaveLength(count);
    expect((impacts.root.children[0] as Mesh).visible).toBe(true);
    impacts.update(10);
    expect(impacts.root.children.every((child) => !child.visible)).toBe(true);
  });
});
