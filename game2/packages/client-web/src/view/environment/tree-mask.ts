import { ClampToEdgeWrapping, DataTexture, LinearFilter, RGBAFormat, UnsignedByteType, Vector4 } from 'three';
import type { TreeLayout } from './tree-crowns.js';

export interface TreeMask {
  /** r: near a trunk, g: under a crown. Both 0..255. */
  readonly texture: DataTexture;
  /** minX, minZ, 1 / width, 1 / depth: turns a world position into texture coordinates. */
  readonly rect: Vector4;
  /** 0..1, how much a crown covers this spot. */
  canopyAt(x: number, z: number): number;
}

export interface TreeMaskOptions {
  readonly layout: TreeLayout;
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
  readonly size: number;
}

/** A picture of the whole map that says where trunks stand and where crowns shade the ground. */
export function createTreeMask(options: TreeMaskOptions): TreeMask {
  const { layout, bounds, size } = options;
  const width = bounds.maxX - bounds.minX;
  const depth = bounds.maxZ - bounds.minZ;
  const data = new Uint8Array(size * size * 4);
  const toCellX = (x: number): number => ((x - bounds.minX) / width) * size;
  const toCellZ = (z: number): number => ((z - bounds.minZ) / depth) * size;

  const paint = (x: number, z: number, radius: number, channel: 0 | 1, strength: number): void => {
    const rx = (radius / width) * size;
    const rz = (radius / depth) * size;
    const cx = toCellX(x);
    const cz = toCellZ(z);
    const x0 = Math.max(0, Math.floor(cx - rx));
    const x1 = Math.min(size - 1, Math.ceil(cx + rx));
    const z0 = Math.max(0, Math.floor(cz - rz));
    const z1 = Math.min(size - 1, Math.ceil(cz + rz));
    for (let j = z0; j <= z1; j += 1) {
      for (let i = x0; i <= x1; i += 1) {
        const d = Math.hypot((i + 0.5 - cx) / rx, (j + 0.5 - cz) / rz);
        if (d >= 1) continue;
        const falloff = 1 - d * d * (3 - 2 * d);
        const value = Math.round(255 * strength * falloff);
        const at = (j * size + i) * 4 + channel;
        if (value > (data[at] ?? 0)) data[at] = value;
      }
    }
  };

  for (const trunk of layout.trunks) paint(trunk.x, trunk.z, Math.max(1.1, trunk.radius * 3), 0, 1);
  for (const card of layout.canopy) paint(card.x, card.z, card.radius * 1.15, 1, 0.9);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;

  const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  return {
    texture,
    rect: new Vector4(bounds.minX, bounds.minZ, 1 / width, 1 / depth),
    canopyAt(x: number, z: number): number {
      const i = Math.min(size - 1, Math.max(0, Math.floor(toCellX(x))));
      const j = Math.min(size - 1, Math.max(0, Math.floor(toCellZ(z))));
      return (data[(j * size + i) * 4 + 1] ?? 0) / 255;
    },
  };
}
