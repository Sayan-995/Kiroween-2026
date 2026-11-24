import { Bone, Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createHeadLook, headTurnTarget } from './head-look.js';

const deg = (d: number): number => (d * Math.PI) / 180;

describe('headTurnTarget', () => {
  it('follows the view to the side, clamps it, and faces ahead when looking back', () => {
    expect(headTurnTarget(deg(30))).toBeCloseTo(deg(30));
    expect(headTurnTarget(deg(-100))).toBeCloseTo(deg(-80));
    expect(headTurnTarget(deg(160))).toBe(0);
    expect(headTurnTarget(deg(-300))).toBeCloseTo(deg(60));
  });
});

/** body -> head -> (nose, tail): a head that carries the body behind it, like the snake. */
function rig(): { root: Group; head: Bone; nose: Bone; tail: Bone } {
  const root = new Group();
  const body = new Bone();
  const head = new Bone();
  const nose = new Bone();
  const tail = new Bone();
  head.name = 'head';
  tail.name = 'tail';
  nose.position.set(0, 0, 1);
  tail.position.set(0, 0, -2);
  root.add(body);
  body.add(head);
  head.add(nose, tail);
  return { root, head, nose, tail };
}

describe('createHeadLook', () => {
  it('turns the head toward the view, keeps the counter bone in place and does not add up on bones no clip animates', () => {
    const { root, nose, tail } = rig();
    const look = createHeadLook(root, ['head'], 'tail');
    for (let i = 0; i < 100; i += 1) look.update(deg(90), 0.1);
    const n = nose.getWorldPosition(new Vector3());
    expect(Math.atan2(n.x, n.z)).toBeCloseTo(deg(80), 3);
    expect(tail.getWorldPosition(new Vector3()).distanceTo(new Vector3(0, 0, -2))).toBeLessThan(1e-6);
    for (let i = 0; i < 100; i += 1) look.update(undefined, 0.1);
    const back = nose.getWorldPosition(new Vector3());
    expect(back.distanceTo(new Vector3(0, 0, 1))).toBeLessThan(1e-3);
  });
});
