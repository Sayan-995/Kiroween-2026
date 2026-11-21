import { readFileSync } from 'node:fs';
import { AnimationMixer, Box3 } from 'three';
import type { Object3D } from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import { idleInPlace, measureIdle } from './kong-body.js';

// FBXLoader asks for a canvas only to decode embedded pictures; the model has none it needs here.
const stubElement = (): unknown => ({ style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, getContext: () => null });
Object.assign(globalThis, { self: globalThis, document: { createElementNS: stubElement, createElement: stubElement } });

const parse = (path: string): Object3D => {
  const bytes = readFileSync(new URL(`../../../../../king-kong-2005/${path}`, import.meta.url));
  return new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '');
};

describe('Kong idle', () => {
  it('stands on the origin with its hips over it', { timeout: 60_000 }, () => {
    const model = parse('source/Kong.fbx');
    const source = parse('animations/Orc Idle.fbx').animations[0];
    if (source === undefined) throw new Error('no idle clip');
    const idle = idleInPlace(source);
    expect(idle.tracks.some((track) => track.name === 'Armature.position')).toBe(false);
    const { height, offset } = measureIdle(model, idle);
    expect(height).toBeGreaterThan(4);
    expect(height).toBeLessThan(5);
    // Posed with the offset, the lowest point is on the ground.
    const copy = clone(model);
    copy.position.copy(offset);
    const mixer = new AnimationMixer(copy);
    mixer.clipAction(idle).play();
    mixer.setTime(0);
    copy.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(copy, true);
    expect(Math.abs(bounds.min.y)).toBeLessThan(0.01);
    expect(Math.hypot(offset.x, offset.z)).toBeLessThan(0.5);
  });
});
