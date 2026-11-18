import type { Vec3 } from '@game2/contracts';
import { BufferAttribute, BufferGeometry, Group, Line, LineBasicMaterial } from 'three';
import type { Object3D } from 'three';

export interface ShotTracers {
  readonly root: Object3D;
  /** Sends a bullet streak from `from` to `to`. The oldest streak is reused when all are in use. */
  spawn(from: Vec3, to: Vec3, nowSeconds: number): void;
  update(nowSeconds: number): void;
}

const TRACER_COUNT = 32;
/** Metres per second of the streak. Real bullets are faster; this is slow enough to be seen. */
const SPEED = 450;
/** Length of the visible streak in metres. */
const STREAK_LENGTH = 4;
/** A streak that has arrived stays this long, fading. */
const LINGER_SECONDS = 0.04;

/** Bullet streaks for shots of other characters: a short bright segment that flies from the muzzle to where the bullet stopped. */
export function createShotTracers(): ShotTracers {
  const root = new Group();
  root.name = 'shot-tracers';
  const tracers = Array.from({ length: TRACER_COUNT }, () => {
    const positions = new BufferAttribute(new Float32Array(6), 3);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', positions);
    const material = new LineBasicMaterial({ color: 0xffe2a0, transparent: true, toneMapped: false });
    const line = new Line(geometry, material);
    line.visible = false;
    line.frustumCulled = false;
    root.add(line);
    // Plain numbers, so a shot copies the start and direction in and keeps no reference to the caller's objects.
    return { line, positions, material, bornAt: -Infinity, fromX: 0, fromY: 0, fromZ: 0, dirX: 0, dirY: 0, dirZ: -1, length: 0 };
  });
  let next = 0;

  return {
    root,
    spawn(from, to, nowSeconds): void {
      const tracer = tracers[next];
      next = (next + 1) % TRACER_COUNT;
      if (tracer === undefined) return;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dz = to.z - from.z;
      const length = Math.hypot(dx, dy, dz);
      if (length < 1e-6) return;
      tracer.fromX = from.x;
      tracer.fromY = from.y;
      tracer.fromZ = from.z;
      tracer.dirX = dx / length;
      tracer.dirY = dy / length;
      tracer.dirZ = dz / length;
      tracer.length = length;
      tracer.bornAt = nowSeconds;
      tracer.material.opacity = 1;
      tracer.line.visible = true;
    },
    update(nowSeconds): void {
      for (const tracer of tracers) {
        if (!tracer.line.visible) continue;
        const age = nowSeconds - tracer.bornAt;
        const head = Math.min(tracer.length, SPEED * age);
        const tail = Math.max(0, head - STREAK_LENGTH);
        const arrivedAt = tracer.length / SPEED;
        if (age >= arrivedAt + LINGER_SECONDS) {
          tracer.line.visible = false;
          continue;
        }
        tracer.material.opacity = age > arrivedAt ? 1 - (age - arrivedAt) / LINGER_SECONDS : 1;
        tracer.positions.setXYZ(0, tracer.fromX + tracer.dirX * tail, tracer.fromY + tracer.dirY * tail, tracer.fromZ + tracer.dirZ * tail);
        tracer.positions.setXYZ(1, tracer.fromX + tracer.dirX * head, tracer.fromY + tracer.dirY * head, tracer.fromZ + tracer.dirZ * head);
        tracer.positions.needsUpdate = true;
      }
    },
  };
}
