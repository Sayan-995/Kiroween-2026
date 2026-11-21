import { describe, expect, it } from 'vitest';
import { EDGE_MARGIN_SHARE, MAX_PITCH_DEG, MIN_ORBIT_HEIGHT_METERS, MIN_PITCH_DEG, ORBIT_HEIGHT_METERS, ORBIT_LAP_SECONDS, ORBIT_RADIUS_SHARE, createMenuCamera, menuFraming, orbitPose } from './menu-camera.js';
import type { MenuBounds, MenuFraming, MenuPose, MenuView } from './menu-camera.js';

const bounds: MenuBounds = { minX: -500, maxX: 500, minZ: -500, maxZ: 500, centerGroundY: 10 };

describe('orbitPose', () => {
  it('returns to the same pose after one lap and keeps radius and height', () => {
    const framing = menuFraming(bounds);
    const a = orbitPose(7, bounds, false, undefined, framing);
    const b = orbitPose(7 + ORBIT_LAP_SECONDS, bounds, false, undefined, framing);
    expect(b.position.x).toBeCloseTo(a.position.x, 6);
    expect(b.position.z).toBeCloseTo(a.position.z, 6);
    expect(Math.hypot(a.position.x, a.position.z)).toBeCloseTo(500 * ORBIT_RADIUS_SHARE, 6);
    expect(a.position.y).toBe(10 + framing.heightMeters);
  });

  it('holds the t = 0 pose under reduced motion', () => {
    const framing = menuFraming(bounds);
    expect(orbitPose(55, bounds, true, undefined, framing)).toEqual(orbitPose(0, bounds, true, undefined, framing));
  });
});

/** Where the ray through a point of the picture lands on the floor plane, found without the module's own helpers. */
function landing(bounds: MenuBounds, view: MenuView, framing: MenuFraming, time: number, u: number, v: number): { x: number; z: number } {
  const pose = orbitPose(time, bounds, false, view, framing);
  const forward = { x: pose.target.x - pose.position.x, y: pose.target.y - pose.position.y, z: pose.target.z - pose.position.z };
  const length = Math.hypot(forward.x, forward.y, forward.z);
  const f = { x: forward.x / length, y: forward.y / length, z: forward.z / length };
  // Right is the forward direction turned a quarter on the ground; up completes the frame.
  const flat = Math.hypot(f.x, f.z);
  const r = { x: -f.z / flat, y: 0, z: f.x / flat };
  const up = { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
  const sign = up.y < 0 ? -1 : 1;
  const tanV = Math.tan((view.vFovDeg * Math.PI) / 360);
  const ray = {
    x: f.x + r.x * u * tanV * view.aspect + sign * up.x * v * tanV,
    y: f.y + r.y * u * tanV * view.aspect + sign * up.y * v * tanV,
    z: f.z + r.z * u * tanV * view.aspect + sign * up.z * v * tanV,
  };
  const floor = bounds.floorY ?? bounds.centerGroundY - 30;
  const t = (pose.position.y - floor) / -ray.y;
  return { x: pose.position.x + ray.x * t, z: pose.position.z + ray.z * t };
}

describe('the island edge', () => {
  const views: readonly MenuView[] = [
    { vFovDeg: 75, aspect: 16 / 9 },
    { vFovDeg: 75, aspect: 21 / 9 },
    { vFovDeg: 75, aspect: 4 / 3 },
    { vFovDeg: 75, aspect: 9 / 16 },
    { vFovDeg: 60, aspect: 32 / 9 },
  ];
  const islands: readonly MenuBounds[] = [bounds, { minX: -200, maxX: 200, minZ: -200, maxZ: 200, centerGroundY: 39, floorY: 4 }];

  it('stays out of the picture for the whole lap, at any window shape', () => {
    for (const island of islands) {
      for (const view of views) {
        const margin = (Math.min(island.maxX - island.minX, island.maxZ - island.minZ) / 2) * EDGE_MARGIN_SHARE;
        const framing = menuFraming(island, view);
        for (let time = 0; time < ORBIT_LAP_SECONDS; time += 1.7) {
          for (const u of [-1, -0.5, 0, 0.5, 1]) {
            for (const v of [-1, -0.5, 0, 0.5, 1]) {
              const hit = landing(island, view, framing, time, u, v);
              expect(hit.x).toBeGreaterThanOrEqual(island.minX + margin - 1e-6);
              expect(hit.x).toBeLessThanOrEqual(island.maxX - margin + 1e-6);
              expect(hit.z).toBeGreaterThanOrEqual(island.minZ + margin - 1e-6);
              expect(hit.z).toBeLessThanOrEqual(island.maxZ - margin + 1e-6);
            }
          }
        }
      }
    }
  }, 30_000);

  it('keeps the pitch and the height inside their limits', () => {
    for (const island of islands) {
      for (const view of views) {
        const framing = menuFraming(island, view);
        expect(framing.pitchDeg).toBeGreaterThanOrEqual(MIN_PITCH_DEG);
        expect(framing.pitchDeg).toBeLessThanOrEqual(MAX_PITCH_DEG);
        expect(framing.heightMeters).toBeGreaterThanOrEqual(MIN_ORBIT_HEIGHT_METERS);
        expect(framing.heightMeters).toBeLessThanOrEqual(ORBIT_HEIGHT_METERS);
      }
    }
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
