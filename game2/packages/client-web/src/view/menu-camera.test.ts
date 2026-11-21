import { describe, expect, it } from 'vitest';
import { ORBIT_LAP_SECONDS, createMenuCamera, orbitPose } from './menu-camera.js';
import type { MenuBounds, MenuPose } from './menu-camera.js';

const bounds: MenuBounds = { minX: -500, maxX: 500, minZ: -500, maxZ: 500, centerGroundY: 10 };

describe('orbitPose', () => {
  it('returns to the same pose after one lap and keeps radius and height', () => {
    const a = orbitPose(7, bounds, false);
    const b = orbitPose(7 + ORBIT_LAP_SECONDS, bounds, false);
    expect(b.position.x).toBeCloseTo(a.position.x, 6);
    expect(b.position.z).toBeCloseTo(a.position.z, 6);
    expect(Math.hypot(a.position.x, a.position.z)).toBeCloseTo(300, 6);
    expect(a.position.y).toBe(90);
  });

  it('holds the t = 0 pose under reduced motion', () => {
    expect(orbitPose(55, bounds, true)).toEqual(orbitPose(0, bounds, true));
  });
});

describe('createMenuCamera', () => {
  const setup = () => {
    let time = 0;
    let next = 1;
    const pending = new Map<number, () => void>();
    const poses: MenuPose[] = [];
    let first = 0;
    const camera = createMenuCamera({
      render: (pose) => poses.push(pose),
      raf: (cb) => {
        const id = next++;
        pending.set(id, () => cb(time));
        return id;
      },
      cancel: (id) => void pending.delete(id),
      now: () => time,
      bounds,
      reducedMotion: false,
      onFirstFrame: () => void (first += 1),
    });
    const tick = (ms: number): void => {
      time += ms;
      const [id, run] = [...pending.entries()][0] ?? [];
      if (id === undefined || run === undefined) return;
      pending.delete(id);
      run();
    };
    return { camera, pending, poses, tick, first: () => first };
  };

  it('draws at most 30 frames per second and reports the first frame once', () => {
    const { camera, poses, tick, first } = setup();
    camera.start();
    for (let i = 0; i < 60; i += 1) tick(1000 / 60);
    expect(poses.length).toBeLessThanOrEqual(31);
    expect(poses.length).toBeGreaterThan(25);
    expect(first()).toBe(1);
  });

  it('stop is idempotent and leaves no pending frame', () => {
    const { camera, pending, poses, tick } = setup();
    camera.start();
    tick(34);
    camera.stop();
    camera.stop();
    expect(camera.running).toBe(false);
    expect(pending.size).toBe(0);
    const drawn = poses.length;
    tick(100);
    expect(poses.length).toBe(drawn);
  });
});
