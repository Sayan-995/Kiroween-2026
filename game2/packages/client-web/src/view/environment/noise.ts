import { DataTexture, LinearMipmapLinearFilter, LinearFilter, RepeatWrapping, RGBAFormat, UnsignedByteType } from 'three';
import { createRng } from './rng.js';

/** Tileable noise kept on the CPU (for placing scenery) and uploaded as one texture (for the ground and sky shaders). */
export interface NoiseField {
  readonly size: number;
  /** Fine detail, one value per texel, 0..1. Channels: 0 fine, 1 medium, 2 broad, 3 height. */
  readonly channels: readonly [Float32Array, Float32Array, Float32Array, Float32Array];
  /** Bilinear sample of a channel at a world position. `scale` is how many repeats per metre. Result 0..1. */
  sample(channel: 0 | 1 | 2 | 3, x: number, z: number, scale: number): number;
  /** Texture holding the four channels. */
  readonly texture: DataTexture;
  /** Texture holding the height gradient: r = d/dx, g = d/dz, centred on 0.5. */
  readonly gradient: DataTexture;
}

/** Value noise on a wrapping lattice, summed over octaves. Wraps seamlessly at the texture edge. */
function tileableFbm(size: number, basePeriod: number, octaves: number, seed: number): Float32Array {
  const rng = createRng(seed);
  const out = new Float32Array(size * size);
  let amplitude = 1;
  let period = basePeriod;
  for (let o = 0; o < octaves; o += 1) {
    const lattice = new Float32Array(period * period);
    for (let i = 0; i < lattice.length; i += 1) lattice[i] = rng.next();
    for (let y = 0; y < size; y += 1) {
      const fy = (y / size) * period;
      const iy = Math.floor(fy);
      const ty = fy - iy;
      const sy = ty * ty * (3 - 2 * ty);
      const y0 = (iy % period) * period;
      const y1 = ((iy + 1) % period) * period;
      for (let x = 0; x < size; x += 1) {
        const fx = (x / size) * period;
        const ix = Math.floor(fx);
        const tx = fx - ix;
        const sx = tx * tx * (3 - 2 * tx);
        const x0 = ix % period;
        const x1 = (ix + 1) % period;
        const a = lattice[y0 + x0] ?? 0;
        const b = lattice[y0 + x1] ?? 0;
        const c = lattice[y1 + x0] ?? 0;
        const d = lattice[y1 + x1] ?? 0;
        const value = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
        const at = y * size + x;
        out[at] = (out[at] ?? 0) + value * amplitude;
      }
    }
    amplitude *= 0.5;
    period *= 2;
  }
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of out) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = Math.max(1e-6, hi - lo);
  for (let i = 0; i < out.length; i += 1) out[i] = ((out[i] ?? 0) - lo) / span;
  return out;
}

function makeTexture(data: Uint8Array, size: number): DataTexture {
  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createNoiseField(size: number, seed: number): NoiseField {
  const fine = tileableFbm(size, 16, 4, seed + 1);
  const medium = tileableFbm(size, 8, 4, seed + 2);
  const broad = tileableFbm(size, 4, 3, seed + 3);
  const height = tileableFbm(size, 24, 3, seed + 4);
  const channels = [fine, medium, broad, height] as const;

  const packed = new Uint8Array(size * size * 4);
  const gradient = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const at = y * size + x;
      packed[at * 4] = Math.round((fine[at] ?? 0) * 255);
      packed[at * 4 + 1] = Math.round((medium[at] ?? 0) * 255);
      packed[at * 4 + 2] = Math.round((broad[at] ?? 0) * 255);
      packed[at * 4 + 3] = Math.round((height[at] ?? 0) * 255);
      const left = height[y * size + ((x + size - 1) % size)] ?? 0;
      const right = height[y * size + ((x + 1) % size)] ?? 0;
      const up = height[((y + size - 1) % size) * size + x] ?? 0;
      const down = height[((y + 1) % size) * size + x] ?? 0;
      gradient[at * 4] = Math.round(Math.min(1, Math.max(0, 0.5 + (right - left) * 2.5)) * 255);
      gradient[at * 4 + 1] = Math.round(Math.min(1, Math.max(0, 0.5 + (down - up) * 2.5)) * 255);
      gradient[at * 4 + 2] = 128;
      gradient[at * 4 + 3] = 255;
    }
  }

  const sample = (channel: 0 | 1 | 2 | 3, x: number, z: number, scale: number): number => {
    const data = channels[channel];
    const u = (((x * scale) % 1) + 1) % 1;
    const v = (((z * scale) % 1) + 1) % 1;
    const fx = u * size;
    const fy = v * size;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const x1 = (ix + 1) % size;
    const y1 = (iy + 1) % size;
    const a = data[iy * size + ix] ?? 0;
    const b = data[iy * size + x1] ?? 0;
    const c = data[y1 * size + ix] ?? 0;
    const d = data[y1 * size + x1] ?? 0;
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };

  return { size, channels, sample, texture: makeTexture(packed, size), gradient: makeTexture(gradient, size) };
}
