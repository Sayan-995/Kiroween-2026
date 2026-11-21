import { Group, Vector3 } from 'three';
import type { Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { createSlamShockwave } from './slam-shockwave.js';

const part = (root: Object3D, name: string): Object3D => {
  const found = root.getObjectByName(name);
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};

describe('slam shockwave', () => {
  it('spreads the dust wall to the radius, then hides, and plays again', () => {
    const wave = createSlamShockwave(3);
    const wall = part(wave.root, 'slam-wall');
    expect(wave.root.visible).toBe(false);
    wave.play();
    wave.update(0.1);
    expect(wave.root.visible).toBe(true);
    expect(wall.scale.x).toBeGreaterThan(0);
    expect(wall.scale.x).toBeLessThan(3);
    wave.update(0.3);
    expect(wall.scale.x).toBeCloseTo(3, 5);
    wave.update(0.5);
    expect(wall.visible).toBe(false);
    expect(wave.root.visible).toBe(true);
    wave.update(0.5);
    expect(wave.root.visible).toBe(false);
    wave.play();
    wave.update(0.05);
    expect(wave.root.visible).toBe(true);
    wave.dispose();
  });

  it('in water rises from the water surface, higher than the dust wall', () => {
    const body = new Group();
    body.position.set(0, 2, 0);
    const wave = createSlamShockwave(3);
    body.add(wave.root);
    body.updateMatrixWorld(true);
    const wall = part(wave.root, 'slam-wall');
    wave.play();
    wave.update(0.325);
    const dustHeight = wall.scale.y;
    wave.play(4);
    wave.update(0.325);
    wave.root.updateMatrixWorld(true);
    expect(wave.root.getWorldPosition(new Vector3()).y).toBeCloseTo(4, 5);
    expect(wall.scale.y).toBeGreaterThan(dustHeight);
    wave.dispose();
  });

  it('stays where the landing was when the body walks and turns away', () => {
    const body = new Group();
    body.position.set(10, 2, -4);
    const wave = createSlamShockwave(3);
    body.add(wave.root);
    body.updateMatrixWorld(true);
    wave.play();
    body.position.set(14, 2, 1);
    body.rotation.y = 1.2;
    body.updateMatrixWorld(true);
    wave.update(0.5);
    wave.root.updateMatrixWorld(true);
    const at = wave.root.getWorldPosition(new Vector3());
    expect(at.x).toBeCloseTo(10, 5);
    expect(at.y).toBeCloseTo(2, 5);
    expect(at.z).toBeCloseTo(-4, 5);
    wave.dispose();
  });
});
