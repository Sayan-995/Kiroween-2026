import { afterAll, describe, expect, it, vi } from 'vitest';
import { Group } from 'three';
import type { ActorSnapshot } from '@game2/contracts';
import type { ActorBody, BodyFactory } from './actor-body.js';
import { createActorView } from './actor-view.js';

/** A body factory that counts how often it was called. */
function counting(): { factory: BodyFactory; calls: () => number } {
  let calls = 0;
  const factory: BodyFactory = (): ActorBody => {
    calls += 1;
    return { root: new Group(), update: () => undefined, onShot: () => undefined, muzzleWorld: () => undefined, dispose: () => undefined };
  };
  return { factory, calls: () => calls };
}

describe('createActorView bodies', () => {
  // The health bar draws on a canvas; the tests run without a page, so a canvas that draws nothing stands in.
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => null }) });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it('makes the body of every form once, when the character is added, so a change of form builds nothing', () => {
    const soldier = counting();
    const eagle = counting();
    const view = createActorView('a', new Map([['soldier', soldier.factory], ['eagle', eagle.factory]]), { showHealthBar: false });
    expect(soldier.calls()).toBe(1);
    expect(eagle.calls()).toBe(1);
    const snapshot = (form: string): ActorSnapshot =>
      ({ id: 'a', form, position: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, height: 1.8, health: 100, maxHealth: 100, alive: true, respawns: 0, motion: 'stand', velocity: { x: 0, y: 0, z: 0 } }) as unknown as ActorSnapshot;
    view.update(snapshot('soldier'), snapshot('soldier'), 1, 0.016);
    view.update(snapshot('soldier'), snapshot('eagle'), 1, 0.016);
    view.update(snapshot('eagle'), snapshot('soldier'), 1, 0.016);
    expect(soldier.calls()).toBe(1);
    expect(eagle.calls()).toBe(1);
    view.dispose();
  });
});