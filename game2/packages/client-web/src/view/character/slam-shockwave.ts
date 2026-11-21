import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, Points, PointsMaterial, RingGeometry } from 'three';
import type { Object3D } from 'three';

/** The ground ring and the dust thrown up where a slam lands. Lengths are in metres, at the feet of the body. */
export interface SlamShockwave {
  /** Add this to the body at its feet, outside any model scale. */
  readonly root: Object3D;
  /** Starts the effect again from the feet. */
  play(): void;
  update(deltaSeconds: number): void;
  dispose(): void;
}

/** The ring reaches the slam radius in this time, then fades over the rest of its life. */
const RING_GROW_SECONDS = 0.35;
const RING_SECONDS = 0.7;
/** Width of the ring band as a share of its radius. */
const RING_BAND = 0.18;
const DUST_COUNT = 24;
const DUST_SECONDS = 0.9;
const DUST_GRAVITY = 9;
/** Lifts the ring just off the ground so it does not flicker with the terrain. */
const GROUND_LIFT = 0.05;
const DUST_COLOR = 0xb89f78;

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);

/**
 * A ring that grows from the feet to `radius` (the reach of the slam's damage) and fades, with a burst of dust.
 * Every mesh is made once per body and reused on each landing.
 * shortcut: the ring is flat at the feet, so on a steep slope part of it sinks into the ground; upgrade with a decal projected on the terrain.
 */
export function createSlamShockwave(radius: number): SlamShockwave {
  const ringGeometry = new RingGeometry(1 - RING_BAND, 1, 48);
  ringGeometry.rotateX(-Math.PI / 2);
  const ringMaterial = new MeshBasicMaterial({ color: 0xe8dcc0, transparent: true, depthWrite: false, side: DoubleSide });
  const ring = new Mesh(ringGeometry, ringMaterial);
  ring.position.y = GROUND_LIFT;
  ring.frustumCulled = false;

  const positions = new Float32Array(DUST_COUNT * 3);
  const velocities = new Float32Array(DUST_COUNT * 3);
  const dustPositions = new BufferAttribute(positions, 3);
  const dustGeometry = new BufferGeometry();
  dustGeometry.setAttribute('position', dustPositions);
  const dustMaterial = new PointsMaterial({ color: DUST_COLOR, size: 0.35, transparent: true, depthWrite: false });
  const dust = new Points(dustGeometry, dustMaterial);
  dust.frustumCulled = false;

  const root = new Group();
  root.name = 'slam-shockwave';
  root.add(ring, dust);
  root.visible = false;
  let age = Infinity;

  return {
    root,
    play(): void {
      age = 0;
      root.visible = true;
      for (let i = 0; i < DUST_COUNT; i += 1) {
        // Evenly around the feet with a little jitter, thrown out about as far as the ring and up.
        const angle = ((i + Math.random() * 0.6) / DUST_COUNT) * Math.PI * 2;
        const out = (radius / DUST_SECONDS) * (0.6 + Math.random() * 0.6);
        positions.set([Math.cos(angle) * 0.4, GROUND_LIFT, Math.sin(angle) * 0.4], i * 3);
        velocities.set([Math.cos(angle) * out, 2 + Math.random() * 2.5, Math.sin(angle) * out], i * 3);
      }
      dustPositions.needsUpdate = true;
    },
    update(deltaSeconds): void {
      if (!root.visible) return;
      age += deltaSeconds;
      if (age >= Math.max(RING_SECONDS, DUST_SECONDS)) {
        root.visible = false;
        return;
      }
      const grown = easeOut(Math.min(1, age / RING_GROW_SECONDS));
      ring.visible = age < RING_SECONDS;
      ring.scale.setScalar(Math.max(0.01, radius * grown));
      ringMaterial.opacity = age < RING_GROW_SECONDS ? 0.9 : 0.9 * (1 - (age - RING_GROW_SECONDS) / (RING_SECONDS - RING_GROW_SECONDS));
      for (let k = 0; k < positions.length; k += 3) {
        const vy = (velocities[k + 1] ?? 0) - DUST_GRAVITY * deltaSeconds;
        velocities[k + 1] = vy;
        positions[k] = (positions[k] ?? 0) + (velocities[k] ?? 0) * deltaSeconds;
        positions[k + 1] = Math.max(GROUND_LIFT, (positions[k + 1] ?? 0) + vy * deltaSeconds);
        positions[k + 2] = (positions[k + 2] ?? 0) + (velocities[k + 2] ?? 0) * deltaSeconds;
      }
      dustPositions.needsUpdate = true;
      dustMaterial.opacity = 1 - age / DUST_SECONDS;
    },
    dispose(): void {
      ringGeometry.dispose();
      ringMaterial.dispose();
      dustGeometry.dispose();
      dustMaterial.dispose();
      root.removeFromParent();
    },
  };
}
