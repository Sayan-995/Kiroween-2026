import type { Vec3 } from '@game2/contracts';
import { CircleGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import type { Object3D } from 'three';

export interface ImpactEffects {
  readonly root: Object3D;
  /** Puts a bullet mark on a surface. The oldest mark is reused when all are in use. */
  spawn(point: Vec3, normal: Vec3, nowSeconds: number): void;
  update(nowSeconds: number): void;
}

const MARK_COUNT = 48;
const LIFETIME_SECONDS = 4;
const FADE_SECONDS = 1.5;

/** Bullet marks drawn on the surface that was hit. A fixed pool of meshes, no allocation per shot. */
export function createImpactEffects(): ImpactEffects {
  const geometry = new CircleGeometry(0.06, 12);
  const marks = Array.from({ length: MARK_COUNT }, () => {
    const material = new MeshBasicMaterial({ color: 0x151515, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const mesh = new Mesh(geometry, material);
    mesh.visible = false;
    mesh.frustumCulled = false;
    return { mesh, material, bornAt: -Infinity };
  });
  const root = new Group();
  root.name = 'impact-marks';
  for (const mark of marks) root.add(mark.mesh);
  let next = 0;

  return {
    root,
    spawn(point, normal, nowSeconds): void {
      const mark = marks[next];
      next = (next + 1) % MARK_COUNT;
      if (mark === undefined) return;
      mark.bornAt = nowSeconds;
      mark.material.opacity = 1;
      mark.mesh.visible = true;
      mark.mesh.position.set(point.x + normal.x * 0.02, point.y + normal.y * 0.02, point.z + normal.z * 0.02);
      mark.mesh.lookAt(point.x + normal.x, point.y + normal.y, point.z + normal.z);
    },
    update(nowSeconds): void {
      for (const mark of marks) {
        if (!mark.mesh.visible) continue;
        const age = nowSeconds - mark.bornAt;
        if (age >= LIFETIME_SECONDS) {
          mark.mesh.visible = false;
        } else if (age > LIFETIME_SECONDS - FADE_SECONDS) {
          mark.material.opacity = (LIFETIME_SECONDS - age) / FADE_SECONDS;
        }
      }
    },
  };
}
