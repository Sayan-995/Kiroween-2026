import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import type { Rng } from './rng.js';

/**
 * Plants built from real geometry: no pictures, no cut-outs.
 * Every vertex carries a shade (vertex colour) that the scenery multiplies by one tint per plant,
 * and a texture coordinate v that runs from 0 at the root to 1 at the outer tip and drives the wind bend.
 */

interface MeshData {
  readonly positions: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly colors: number[];
  readonly indices: number[];
}

type Shade = readonly [number, number, number];

function emptyData(): MeshData {
  return { positions: [], normals: [], uvs: [], colors: [], indices: [] };
}

function toGeometry(data: MeshData): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(data.positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(data.normals, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(data.uvs, 2));
  geometry.setAttribute('color', new Float32BufferAttribute(data.colors, 3));
  geometry.setIndex(data.indices);
  geometry.computeBoundingSphere();
  geometry.computeBoundingBox();
  return geometry;
}

function pushVertex(data: MeshData, p: Vector3, n: Vector3, v: number, shade: Shade): number {
  const index = data.positions.length / 3;
  data.positions.push(p.x, p.y, p.z);
  data.normals.push(n.x, n.y, n.z);
  data.uvs.push(0.5, v);
  data.colors.push(shade[0], shade[1], shade[2]);
  return index;
}

/**
 * A tuft of separate grass blades, each a tapered, leaning ribbon with its own height, width and shade.
 * `widthScale` widens every blade (a far tuft with fewer blades is made wider to cover the same ground).
 */
export function createGrassTuftGeometry(rng: Rng, blades: number, widthScale = 1): BufferGeometry {
  const data = emptyData();
  for (let b = 0; b < blades; b += 1) {
    const angle = rng.next() * Math.PI * 2;
    const reach = 0.3 * Math.sqrt(rng.next());
    const base = new Vector3(Math.cos(angle) * reach, 0, Math.sin(angle) * reach);
    const yaw = rng.next() * Math.PI * 2;
    const right = new Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const forward = new Vector3(-Math.sin(yaw), 0, Math.cos(yaw));
    const height = rng.range(0.55, 1.2);
    const width = rng.range(0.02, 0.04) * widthScale;
    const lean = rng.range(0.03, 0.15);
    const jitter = rng.range(0.85, 1.15);
    const normal = forward.clone().multiplyScalar(0.45).add(new Vector3(0, 0.9, 0)).normalize();
    const root: Shade = [0.42 * jitter, 0.54 * jitter, 0.36 * jitter];
    const middle: Shade = [0.8 * jitter, 0.95 * jitter, 0.55 * jitter];
    const tip: Shade = [1.15 * jitter, 1.2 * jitter, 0.66 * jitter];
    const a = pushVertex(data, base.clone().addScaledVector(right, -width * 0.5), normal, 0, root);
    const c = pushVertex(data, base.clone().addScaledVector(right, width * 0.5), normal, 0, root);
    const mid = base.clone().addScaledVector(forward, lean * 0.35);
    mid.y = height * 0.5;
    const d = pushVertex(data, mid.clone().addScaledVector(right, -width * 0.4), normal, 0.5, middle);
    const e = pushVertex(data, mid.clone().addScaledVector(right, width * 0.4), normal, 0.5, middle);
    const top = base.clone().addScaledVector(forward, lean);
    top.y = height;
    const f = pushVertex(data, top, normal, 1, tip);
    data.indices.push(a, c, d, c, e, d, d, e, f);
  }
  return toGeometry(data);
}
