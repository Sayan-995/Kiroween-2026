import type { Vec3 } from '@game2/contracts';
import { CircleGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, Quaternion, RingGeometry, Vector3 } from 'three';
import type { Object3D } from 'three';

export interface LandingMarker {
  readonly root: Object3D;
  /** Shows the marker on the ground at `point`, lying on the surface with `normal`. */
  show(point: Vec3, normal: Vec3): void;
  hide(): void;
  dispose(): void;
}

const COLOR = 0xff6a3d;
/** Radius of the ring in metres: smaller than the slam's reach, a marker of the spot rather than of the damage. */
const RADIUS = 1.6;
/** Lifts the marker off the surface along its normal so it does not flicker with the terrain. */
const LIFT = 0.06;
const UP = new Vector3(0, 1, 0);

/** Where a charged jump will land: a red-orange ring with a dot at its centre. Only the jumping player sees it. */
export function createLandingMarker(): LandingMarker {
  const ringGeometry = new RingGeometry(0.88, 1, 48);
  ringGeometry.rotateX(-Math.PI / 2);
  const dotGeometry = new CircleGeometry(0.12, 20);
  dotGeometry.rotateX(-Math.PI / 2);
  const material = new MeshBasicMaterial({ color: COLOR, transparent: true, opacity: 0.8, depthWrite: false, side: DoubleSide, fog: false });
  const ring = new Mesh(ringGeometry, material);
  ring.scale.setScalar(RADIUS);
  const dot = new Mesh(dotGeometry, material);
  const root = new Group();
  root.name = 'landing-marker';
  root.add(ring, dot);
  root.visible = false;
  for (const mesh of [ring, dot]) {
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
  }
  const normalVector = new Vector3();
  const turn = new Quaternion();
  return {
    root,
    show(point, normal): void {
      normalVector.set(normal.x, normal.y, normal.z).normalize();
      root.quaternion.copy(turn.setFromUnitVectors(UP, normalVector));
      root.position.set(point.x + normalVector.x * LIFT, point.y + normalVector.y * LIFT, point.z + normalVector.z * LIFT);
      root.visible = true;
    },
    hide(): void {
      root.visible = false;
    },
    dispose(): void {
      ringGeometry.dispose();
      dotGeometry.dispose();
      material.dispose();
      root.removeFromParent();
    },
  };
}
