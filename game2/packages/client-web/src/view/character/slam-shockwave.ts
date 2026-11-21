import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
  Quaternion,
  Vector3,
} from 'three';
import type { Object3D } from 'three';

/**
 * Splashes when a slam at a world point lands in large water and returns the water surface height; undefined on land.
 * The environment implements it.
 */
export type SlamWater = (x: number, y: number, z: number, radius: number) => number | undefined;

/** The dust wall and dust puffs where a slam lands, or a wall and spray of water in water. Lengths are in metres. */
export interface SlamShockwave {
  /** Add this to the body. It stays where the landing was, even if the body moves or turns afterwards. */
  readonly root: Object3D;
  /** Starts the effect again at the body's feet: dust, or water at `waterHeight` when the feet are in water. */
  play(waterHeight?: number): void;
  update(deltaSeconds: number): void;
  dispose(): void;
}

/** The dust wall spreads out to the slam radius in this time. */
const GROW_SECONDS = 0.35;
/** The dust wall rises to this height (m) and settles again. */
const WALL_SECONDS = 0.65;
const WALL_HEIGHT = 1.4;
const PUFF_COUNT = 14;
const PUFF_SECONDS = 1.3;
/** Size of a puff (m) when thrown and when it has spread out. */
const PUFF_START_SIZE = 0.9;
const PUFF_END_SIZE = 2.6;
/** How fast a puff loses its speed, per second: dust drifts to a stop instead of flying off. */
const PUFF_DRAG = 3;
const DUST_COLOR = 0xc4ad88;
/** In water the wall is a crown of water thrown up higher, and the puffs are white spray. */
const WATER_COLOR = 0xe4f1fb;
const WATER_WALL_HEIGHT = 2.4;

const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);
const TAU = Math.PI * 2;

/** A DataTexture samples its nearest pixel by default, which shows blocky steps in a gradient. */
function smooth(texture: DataTexture): DataTexture {
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** A white square picture whose alpha is the given function of the distance from its centre (0 to 1 at the edge). */
function radialTexture(size: number, alphaAt: (r: number) => number): DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const u = ((x + 0.5) / size) * 2 - 1;
      const v = ((y + 0.5) / size) * 2 - 1;
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * Math.max(0, Math.min(1, alphaAt(Math.hypot(u, v)))));
    }
  }
  return smooth(new DataTexture(data, size, size));
}

/** A soft round dust puff. */
const puffTexture = (): DataTexture => radialTexture(32, (r) => (r >= 1 ? 0 : (1 - r) * (1 - r)));

/** One column whose alpha fades from opaque at the bottom to clear at the top: the dust wall's picture. */
function fadeUpTexture(): DataTexture {
  const height = 32;
  const data = new Uint8Array(height * 4);
  for (let y = 0; y < height; y += 1) data.set([255, Math.round(255 * (1 - y / (height - 1)) ** 1.5), 255, 255], y * 4);
  return smooth(new DataTexture(data, 1, height));
}

/**
 * A wall of dust that spreads from the feet to `radius` (the reach of the slam's damage) as it rises and settles, and soft
 * dust puffs that billow out.
 * Every mesh and picture is made once per body and reused on each landing.
 * shortcut: the effects are flat at the feet, so on a steep slope part of them sinks into the ground; upgrade with decals projected on the terrain.
 */
export function createSlamShockwave(radius: number): SlamShockwave {

  const wallGeometry = new CylinderGeometry(1, 1, 1, 48, 1, true);
  wallGeometry.translate(0, 0.5, 0);
  const wallTexture = fadeUpTexture();
  const wallMaterial = new MeshBasicMaterial({ color: DUST_COLOR, alphaMap: wallTexture, transparent: true, depthWrite: false, side: DoubleSide });
  const wall = new Mesh(wallGeometry, wallMaterial);
  wall.name = 'slam-wall';
  wall.renderOrder = 3;

  const positions = new Float32Array(PUFF_COUNT * 3);
  const velocities = new Float32Array(PUFF_COUNT * 3);
  const puffPositions = new BufferAttribute(positions, 3);
  const puffGeometry = new BufferGeometry();
  puffGeometry.setAttribute('position', puffPositions);
  const puffMap = puffTexture();
  const puffMaterial = new PointsMaterial({ color: DUST_COLOR, map: puffMap, size: PUFF_START_SIZE, transparent: true, depthWrite: false });
  const puffs = new Points(puffGeometry, puffMaterial);
  puffs.name = 'slam-puffs';
  puffs.renderOrder = 4;

  const root = new Group();
  root.name = 'slam-shockwave';
  for (const part of [wall, puffs]) {
    part.frustumCulled = false;
    root.add(part);
  }
  root.visible = false;
  let age = Infinity;
  /** Where the landing was, in world space. */
  const anchor = new Vector3();
  const parentTurn = new Quaternion();
  let wallHeight = WALL_HEIGHT;

  return {
    root,
    play(waterHeight): void {
      age = 0;
      root.visible = true;
      if (root.parent !== null) root.parent.getWorldPosition(anchor);
      else anchor.set(0, 0, 0);
      const wet = waterHeight !== undefined;
      if (wet) anchor.y = waterHeight;
      wallHeight = wet ? WATER_WALL_HEIGHT : WALL_HEIGHT;
      wallMaterial.color.setHex(wet ? WATER_COLOR : DUST_COLOR);
      puffMaterial.color.setHex(wet ? WATER_COLOR : DUST_COLOR);
      for (let i = 0; i < PUFF_COUNT; i += 1) {
        // Evenly around the feet with a little jitter, rolling out to about the radius and a little up.
        const angle = ((i + Math.random() * 0.6) / PUFF_COUNT) * TAU;
        const out = radius * PUFF_DRAG * (0.6 + Math.random() * 0.4);
        positions.set([Math.cos(angle) * 0.5, 0.3, Math.sin(angle) * 0.5], i * 3);
        velocities.set([Math.cos(angle) * out, 0.8 + Math.random() * 1.2, Math.sin(angle) * out], i * 3);
      }
      puffPositions.needsUpdate = true;
    },
    update(deltaSeconds): void {
      if (!root.visible) return;
      age += deltaSeconds;
      if (age >= PUFF_SECONDS) {
        root.visible = false;
        return;
      }
      // Undo the body's place and heading, so the effect stays where the landing was.
      const parent = root.parent;
      if (parent !== null) {
        parent.getWorldQuaternion(parentTurn).invert();
        root.quaternion.copy(parentTurn);
        root.position.copy(anchor);
        parent.worldToLocal(root.position);
      }
      const grown = easeOut(Math.min(1, age / GROW_SECONDS));

      wall.visible = age < WALL_SECONDS;
      const rise = Math.min(1, age / WALL_SECONDS);
      wall.scale.set(Math.max(0.01, radius * grown), Math.max(0.01, wallHeight * Math.sin(Math.PI * rise)), Math.max(0.01, radius * grown));
      wallMaterial.opacity = 0.7 * (1 - rise);

      const slow = Math.exp(-PUFF_DRAG * deltaSeconds);
      for (let k = 0; k < positions.length; k += 1) {
        const v = (velocities[k] ?? 0) * slow;
        velocities[k] = v;
        positions[k] = (positions[k] ?? 0) + v * deltaSeconds;
      }
      puffPositions.needsUpdate = true;
      const spread = age / PUFF_SECONDS;
      puffMaterial.size = PUFF_START_SIZE + (PUFF_END_SIZE - PUFF_START_SIZE) * easeOut(spread);
      puffMaterial.opacity = 0.75 * (1 - spread);
    },
    dispose(): void {
      for (const disposable of [wallGeometry, wallTexture, wallMaterial, puffGeometry, puffMap, puffMaterial]) disposable.dispose();
      root.removeFromParent();
    },
  };
}
