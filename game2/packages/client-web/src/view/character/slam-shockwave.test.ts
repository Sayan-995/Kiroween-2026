import type { Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { createSlamShockwave } from './slam-shockwave.js';

describe('slam shockwave', () => {
  it('grows the ring to the radius, then hides, and plays again', () => {
    const wave = createSlamShockwave(3);
    const ring = wave.root.children[0] as Mesh;
    expect(wave.root.visible).toBe(false);
    wave.play();
    wave.update(0.1);
    expect(wave.root.visible).toBe(true);
    expect(ring.scale.x).toBeGreaterThan(0);
    expect(ring.scale.x).toBeLessThan(3);
    wave.update(0.3);
    expect(ring.scale.x).toBeCloseTo(3, 5);
    wave.update(1);
    expect(wave.root.visible).toBe(false);
    wave.play();
    wave.update(0.05);
    expect(wave.root.visible).toBe(true);
    wave.dispose();
  });
});
