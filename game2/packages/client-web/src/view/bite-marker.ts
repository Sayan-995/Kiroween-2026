import { CircleGeometry, Group, Mesh, MeshBasicMaterial, RingGeometry } from 'three';
import type { Object3D } from 'three';

/** What the marker shows: no bite now (on cooldown), a bite that would miss, or one that would reach a character. */
export type BiteMarkerState = 'cooldown' | 'ready' | 'target';

export interface BiteMarker {
  readonly root: Object3D;
  /** Puts the marker on the ground at the point the bite reaches. `hidden` takes it away (not in a biting form). */
  update(point: { readonly x: number; readonly y: number; readonly z: number } | undefined, state: BiteMarkerState, seconds: number): void;
  dispose(): void;
}

const COLOURS: Readonly<Record<BiteMarkerState, number>> = { cooldown: 0xe0b24a, ready: 0xd8ffd0, target: 0xff3b30 };
/** Lifts the marker off the ground so the terrain does not cover it. */
const LIFT = 0.04;

/**
 * A ring on the ground in front of the snake, where its aimed bite lands while Space is held. It turns red when a
 * character is in reach and amber while the bite is not ready again.
 */
export function createBiteMarker(): BiteMarker {
  const root = new Group();
  root.name = 'bite-marker';
  root.visible = false;
  const material = new MeshBasicMaterial({ color: COLOURS.ready, transparent: true, opacity: 0.85, depthWrite: false });
  const ringGeometry = new RingGeometry(0.2, 0.27, 40);
  const dotGeometry = new CircleGeometry(0.06, 20);
  const ring = new Mesh(ringGeometry, material);
  const dot = new Mesh(dotGeometry, material);
  for (const mesh of [ring, dot]) {
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = 10;
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  let shown: BiteMarkerState | undefined;

  return {
    root,
    update(point, state, seconds): void {
      root.visible = point !== undefined;
      if (point === undefined) return;
      root.position.set(point.x, point.y + LIFT, point.z);
      if (state !== shown) {
        shown = state;
        material.color.setHex(COLOURS[state]);
      }
      // A target in reach makes the ring beat.
      const pulse = state === 'target' ? 1 + 0.18 * Math.sin(seconds * 14) : 1;
      ring.scale.setScalar(pulse);
      material.opacity = state === 'cooldown' ? 0.5 : 0.85;
    },
    dispose(): void {
      ringGeometry.dispose();
      dotGeometry.dispose();
      material.dispose();
      root.removeFromParent();
    },
  };
}
