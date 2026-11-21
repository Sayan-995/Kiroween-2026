import { readFileSync } from 'node:fs';
import { AnimationMixer, Box3, LoopOnce, Vector3 } from 'three';
import type { AnimationClip, Object3D } from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import { chooseKongClip, measureIdle } from './kong-body.js';
import { inPlace, mirrorClip, mirrorName, skeletonOf, withoutLift, withoutTurn } from './kong-clips.js';

// FBXLoader asks for a canvas only to decode embedded pictures; the model has none it needs here.
const stubElement = (): unknown => ({ style: {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, getContext: () => null });
Object.assign(globalThis, { self: globalThis, document: { createElementNS: stubElement, createElement: stubElement } });

const parse = (path: string): Object3D => {
  const bytes = readFileSync(new URL(`../../../../../king-kong-2005/${path}`, import.meta.url));
  return new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '');
};
const clipOf = (file: string): AnimationClip => {
  const clip = parse(`animations/${file}`).animations[0];
  if (clip === undefined) throw new Error(`no clip in ${file}`);
  return clip;
};

/** Plays `clip` once on a copy of `skeleton` and reads `measure` at the given share of its length. */
function at(skeleton: Object3D, clip: AnimationClip, share: number, measure: (pose: Object3D) => number): number {
  const pose = skeleton.clone(true);
  const mixer = new AnimationMixer(pose);
  const action = mixer.clipAction(clip);
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  mixer.setTime(clip.duration * share);
  pose.updateMatrixWorld(true);
  return measure(pose);
}
const point = (pose: Object3D, name: string): Vector3 => pose.getObjectByName(name)?.getWorldPosition(new Vector3()) ?? new Vector3();
/** Heading of the hips in degrees, 0 at rest; positive turns left. */
const heading = (pose: Object3D): number => {
  const line = point(pose, 'leg_left_thigh').sub(point(pose, 'leg_right_thigh'));
  return (Math.atan2(-line.z, line.x) * 180) / Math.PI;
};
const lowestToe = (pose: Object3D): number => Math.min(point(pose, 'leg_left_toes').y, point(pose, 'leg_right_toes').y);

describe('Kong clips', () => {
  const model = parse('source/Kong.fbx');
  const skeleton = skeletonOf(model);

  it('stands the idle on the origin with its hips over it', { timeout: 60_000 }, () => {
    const idle = inPlace(clipOf('Orc Idle.fbx'), 'idle');
    const { height, offset } = measureIdle(model, idle);
    expect(height).toBeGreaterThan(4);
    expect(height).toBeLessThan(5);
    const copy = clone(model);
    copy.position.copy(offset);
    const mixer = new AnimationMixer(copy);
    mixer.clipAction(idle).play();
    mixer.setTime(0);
    copy.updateMatrixWorld(true);
    expect(Math.abs(new Box3().setFromObject(copy, true).min.y)).toBeLessThan(0.01);
    expect(Math.hypot(offset.x, offset.z)).toBeLessThan(0.5);
  });

  it('walks on the spot', { timeout: 30_000 }, () => {
    const walk = inPlace(clipOf('Mutant Walking.fbx'), 'walk');
    for (const share of [0, 0.5, 1]) expect(Math.abs(at(skeleton, walk, share, (pose) => point(pose, 'root_hips').z))).toBeLessThan(0.5);
  });

  it('turns right on the spot, and mirrors the turn into a left one', { timeout: 30_000 }, () => {
    const raw = inPlace(clipOf('Unarmed Turn Right 90.fbx'), 'raw');
    expect(at(skeleton, raw, 1, heading)).toBeLessThan(-80);
    expect(at(skeleton, mirrorClip(raw, skeleton, 'left'), 1, heading)).toBeGreaterThan(80);
    const right = withoutTurn(raw, skeleton, 'right');
    for (const share of [0.5, 1]) expect(Math.abs(at(skeleton, right, share, heading))).toBeLessThan(3);
    expect(mirrorName('arm_left_elbow')).toBe('arm_right_elbow');
    expect(mirrorName('spine_upper')).toBe('spine_upper');
  });

  it('takes the leap height out of the jump', { timeout: 30_000 }, () => {
    const jump = withoutLift(inPlace(clipOf('Mutant Jump Attack.fbx'), 'jump'), skeleton, 'jump', { takeoff: 0.45, touchdown: 1.63 });
    const ground = at(skeleton, jump, 0, lowestToe);
    for (const time of [0.8, 1.0, 1.3]) expect(Math.abs(at(skeleton, jump, time / jump.duration, lowestToe) - ground)).toBeLessThan(0.1);
  });
});

describe('chooseKongClip', () => {
  const base = { speed: 0, grounded: true, motion: 'stand', runFrom: 3.5 };
  it('picks by air, turning and speed', () => {
    expect(chooseKongClip({ ...base, grounded: false })).toBe('jump');
    expect(chooseKongClip(base)).toBe('idle');
    expect(chooseKongClip({ ...base, motion: 'turnLeft' })).toBe('turnLeft');
    expect(chooseKongClip({ ...base, motion: 'turnRight' })).toBe('turnRight');
    expect(chooseKongClip({ ...base, speed: 2, motion: 'walk' })).toBe('walk');
    expect(chooseKongClip({ ...base, speed: 4 })).toBe('run');
  });
});
