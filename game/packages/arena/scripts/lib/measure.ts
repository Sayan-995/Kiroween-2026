import { NodeIO, getBounds } from '@gltf-transform/core';
import type { Document, Material, Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import type { Transform } from '@gltf-transform/extensions';
import { decode } from 'fast-png';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface Bitmap {
  readonly width: number;
  readonly height: number;
  /** RGBA, 8 bit per channel. */
  readonly rgba: Uint8Array;
}

export interface MaterialUse {
  readonly textureName: string;
  readonly triangles: number;
}

export interface Measurement {
  readonly triangles: number;
  readonly sizeM: readonly [number, number, number];
  readonly dominantColor: string;
  readonly materials: readonly MaterialUse[];
  readonly normalTextures: readonly string[];
  readonly alphaMode: string;
  readonly alphaCutoff: number | undefined;
  readonly doubleSided: boolean;
}

export function decodePng(bytes: Uint8Array): Bitmap {
  const img = decode(bytes);
  const { width, height, channels, depth } = img;
  const rgba = new Uint8Array(width * height * 4);
  const data = img.data as ArrayLike<number>;
  const shift = depth === 16 ? 8 : 0;
  const palette = img.palette;
  for (let i = 0; i < width * height; i++) {
    let r: number, g: number, b: number, a = 255;
    if (palette !== undefined && img.depth <= 8) {
      const entry = palette[data[i] as number] ?? [0, 0, 0];
      r = entry[0] ?? 0; g = entry[1] ?? 0; b = entry[2] ?? 0;
      a = entry[3] ?? 255;
    } else if (channels === 1) {
      r = g = b = (data[i] as number) >> shift;
    } else if (channels === 2) {
      r = g = b = (data[i * 2] as number) >> shift;
      a = (data[i * 2 + 1] as number) >> shift;
    } else {
      r = (data[i * channels] as number) >> shift;
      g = (data[i * channels + 1] as number) >> shift;
      b = (data[i * channels + 2] as number) >> shift;
      a = channels === 4 ? (data[i * channels + 3] as number) >> shift : 255;
    }
    rgba.set([r, g, b, a], i * 4);
  }
  return { width, height, rgba };
}

export function hex(r: number, g: number, b: number): string {
  const h = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function parseHex(color: string): [number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color);
  if (m === null) throw new Error(`invalid hex colour ${color}`);
  return [parseInt(m[1] as string, 16), parseInt(m[2] as string, 16), parseInt(m[3] as string, 16)];
}

/** Colour at (u, v) with the glTF convention (origin top left), nearest texel. */
export function sampleBitmap(bmp: Bitmap, u: number, v: number): [number, number, number, number] {
  const wrap = (t: number): number => t - Math.floor(t);
  const x = Math.min(bmp.width - 1, Math.floor(wrap(u) * bmp.width));
  const y = Math.min(bmp.height - 1, Math.floor(wrap(v) * bmp.height));
  const o = (y * bmp.width + x) * 4;
  return [bmp.rgba[o] as number, bmp.rgba[o + 1] as number, bmp.rgba[o + 2] as number, bmp.rgba[o + 3] as number];
}

function linearToSrgbByte(c: number): number {
  const s = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return s * 255;
}

export function createReader(): NodeIO {
  return new NodeIO().registerExtensions(ALL_EXTENSIONS);
}

function textureLabel(material: Material): string {
  const tex = material.getBaseColorTexture();
  if (tex === null) return '';
  const uri = tex.getURI();
  return uri !== '' ? uri : tex.getName();
}

interface UvTransform { readonly offset: readonly number[]; readonly scale: readonly number[]; readonly rotation: number }

function textureTransform(material: Material): UvTransform | null {
  const info = material.getBaseColorTextureInfo();
  if (info === null) return null;
  const ext = info.getExtension<Transform>('KHR_texture_transform');
  if (ext === null) return null;
  return { offset: ext.getOffset(), scale: ext.getScale(), rotation: ext.getRotation() };
}

function applyTransform(u: number, v: number, t: UvTransform | null): [number, number] {
  if (t === null) return [u, v];
  const sx = u * (t.scale[0] as number);
  const sy = v * (t.scale[1] as number);
  const c = Math.cos(t.rotation);
  const s = Math.sin(t.rotation);
  return [c * sx + s * sy + (t.offset[0] as number), -s * sx + c * sy + (t.offset[1] as number)];
}

function primitiveTriangles(prim: Primitive): number {
  if (prim.getMode() !== 4) return 0;
  const idx = prim.getIndices();
  if (idx !== null) return idx.getCount() / 3;
  const pos = prim.getAttribute('POSITION');
  return pos === null ? 0 : pos.getCount() / 3;
}

/**
 * Measures a glTF or GLB file. When aseColorTexture names a file that the model does not use, it replaces
 * the base colour texture of a model with exactly one textured material (the registry override).
 */
export async function measureFile(filePath: string, baseColorTexture?: string): Promise<Measurement> {
  const doc: Document = await createReader().read(filePath);
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (scene === undefined) throw new Error(`no scene in ${filePath}`);

  let triangles = 0;
  const uses = new Map<string, number>();
  const bitmaps = new Map<object, Bitmap>();
  let sumR = 0, sumG = 0, sumB = 0, samples = 0;
  let alphaMode = 'OPAQUE';
  let alphaCutoff: number | undefined;
  let doubleSided = false;
  const normals = new Set<string>();

  const used = new Set(root.listMaterials().map((m) => textureLabel(m)).filter((s) => s !== ''));
  let override: Bitmap | undefined;
  if (baseColorTexture !== undefined && !used.has(baseColorTexture)) {
    if (used.size !== 1) throw new Error(`cannot override texture of ${filePath}: ${used.size} textured materials`);
    override = decodePng(readFileSync(join(dirname(filePath), baseColorTexture)));
  }

  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (mesh === null) return;
    for (const prim of mesh.listPrimitives()) {
      const tris = primitiveTriangles(prim);
      triangles += tris;
      const material = prim.getMaterial();
      const label = material === null ? '' : textureLabel(material);
      uses.set(label, (uses.get(label) ?? 0) + tris);
      if (material !== null) {
        if (material.getAlphaMode() === 'MASK') {
          alphaMode = 'MASK';
          alphaCutoff = Math.round(material.getAlphaCutoff() * 100) / 100;
        }
        if (material.getDoubleSided()) doubleSided = true;
        const nt = material.getNormalTexture();
        if (nt !== null) normals.add(nt.getURI());
      }
      const pos = prim.getAttribute('POSITION');
      const uv = prim.getAttribute('TEXCOORD_0');
      if (pos === null) continue;
      const idx = prim.getIndices();
      const tex = material?.getBaseColorTexture() ?? null;
      let bmp: Bitmap | undefined;
      if (tex !== null && override !== undefined) {
        bmp = override;
      } else if (tex !== null) {
        bmp = bitmaps.get(tex);
        if (bmp === undefined) {
          const image = tex.getImage();
          if (image === null) throw new Error(`texture ${tex.getURI()} has no data in ${filePath}`);
          bmp = decodePng(image);
          bitmaps.set(tex, bmp);
        }
      }
      const factor = material?.getBaseColorFactor() ?? [1, 1, 1, 1];
      const cutoff = material !== null && material.getAlphaMode() === 'MASK' ? material.getAlphaCutoff() : 0;
      const el: number[] = [0, 0];
      const transform = material === null ? null : textureTransform(material);
      for (let t = 0; t < tris; t++) {
        const corner = (c: number): number => (idx !== null ? idx.getScalar(t * 3 + c) : t * 3 + c);
        let u = 0, v = 0;
        for (let c = 0; c < 3; c++) {
          if (uv !== null) { uv.getElement(corner(c), el); u += el[0] as number; v += el[1] as number; }
        }
        u /= 3; v /= 3;
        let r = 255, g = 255, b = 255, a = 255;
        if (bmp !== undefined) {
          [u, v] = applyTransform(u, v, transform);
          [r, g, b, a] = sampleBitmap(bmp, u, v);
        }
        if (a / 255 < cutoff) continue;
        sumR += (r * linearToSrgbByte(factor[0] as number)) / 255;
        sumG += (g * linearToSrgbByte(factor[1] as number)) / 255;
        sumB += (b * linearToSrgbByte(factor[2] as number)) / 255;
        samples++;
      }
    }
  });

  const bounds = getBounds(scene);
  const size = [0, 1, 2].map((i) => Math.round(((bounds.max[i] as number) - (bounds.min[i] as number)) * 100) / 100);
  return {
    triangles,
    sizeM: [size[0] as number, size[1] as number, size[2] as number],
    dominantColor: samples === 0 ? '#000000' : hex(sumR / samples, sumG / samples, sumB / samples),
    materials: [...uses.entries()].map(([textureName, t]) => ({ textureName, triangles: t })),
    normalTextures: [...normals],
    alphaMode,
    alphaCutoff,
    doubleSided,
  };
}
