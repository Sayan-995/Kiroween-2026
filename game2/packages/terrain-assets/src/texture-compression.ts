// Turns the textures of a glTF document or loose image files into GPU-compressed KTX2 files with mipmaps.
// The encoder and the image resizer are behind `TextureToolkit`, so nothing here depends on a concrete library.
import { KHRTextureBasisu } from '@gltf-transform/extensions';
import type { Document, Material, Texture } from '@gltf-transform/core';
import { z } from 'zod';

const sizeSchema = z.number().int().min(16).max(8192);
const encodingSchema = z.enum(['uastc', 'etc1s']);
export const textureCompressionSchema = z.strictObject({
  version: z.literal(2),
  /** Basis UASTC quality, 0 (fast) to 4 (slow, best). */
  uastcQuality: z.number().int().min(0).max(4),
  /** Basis ETC1S quality, 1 (smallest) to 255 (best). */
  etc1sQuality: z.number().int().min(1).max(255),
  /**
   * The Basis mode for each kind of map. UASTC keeps more detail; ETC1S files are several times smaller to download
   * (about 7 times for a 2048 colour map) and lose a little detail. ETC1S is poor for normal maps.
   */
  encoding: z.strictObject({ color: encodingSchema, data: encodingSchema, normal: encodingSchema }),
  terrain: z.strictObject({
    maxSize: sizeSchema,
    /** Textures the client also reads on the CPU. They stay plain images (shrunk to the size given here). */
    keepAsImage: z.record(z.string(), sizeSchema),
  }),
  /** The cut-out trees made by `pnpm assets:trees` (textures inside the .glb are named, not filed). */
  trees: z.strictObject({ maxSize: sizeSchema, keepAsImage: z.record(z.string(), sizeSchema) }),
  animals: z.strictObject({ maxSize: sizeSchema }),
  firstPerson: z.strictObject({ maxSize: sizeSchema }),
  rifle: z.strictObject({ maxSize: sizeSchema }),
  panorama: z.strictObject({ maxSize: sizeSchema }),
});
export type TextureCompressionConfig = z.infer<typeof textureCompressionSchema>;

/** What a map is used for. It decides the colour handling of the encoder. */
export type TextureKind = 'color' | 'normal' | 'data';
export type Ktx2Encoding = z.infer<typeof encodingSchema>;

/** How every KTX2 file is encoded: the Basis mode per kind of map and the quality of each mode. */
export interface Ktx2Codec {
  readonly uastcQuality: number;
  readonly etc1sQuality: number;
  readonly encoding: Readonly<Record<TextureKind, Ktx2Encoding>>;
}

/** The codec settings of a texture compression config. */
export function codecOf(config: TextureCompressionConfig): Ktx2Codec {
  return { uastcQuality: config.uastcQuality, etc1sQuality: config.etc1sQuality, encoding: config.encoding };
}

export interface Ktx2Job {
  readonly kind: TextureKind;
  /** The longest side of the result, in pixels. A larger source is shrunk, a smaller one is not enlarged. */
  readonly maxSize: number;
  /** Mirror the rows. Needed for textures that three.js loads with `flipY`, because a compressed texture cannot be flipped on load. */
  readonly flipY: boolean;
  readonly codec: Ktx2Codec;
}

export interface EncodedTexture {
  readonly bytes: Uint8Array;
  readonly width: number;
  readonly height: number;
  /** Size of the image that was read, before any shrinking. */
  readonly sourceWidth: number;
  readonly sourceHeight: number;
}

/** The image tools the compression needs. The shipped adapter uses basis_universal (through ktx2-encoder) and libvips (through sharp). */
export interface TextureToolkit {
  /** Shrinks an image to `maxSize` and returns it as an 8-bit PNG or JPEG. An image that is already small enough keeps its size. */
  resize(source: Uint8Array, maxSize: number, format: 'png' | 'jpeg'): Promise<EncodedTexture>;
  /** Encodes an image as KTX2 (UASTC or ETC1S, from `job.codec` and `job.kind`) with a full mip chain and supercompression. */
  encodeKtx2(source: Uint8Array, job: Ktx2Job): Promise<EncodedTexture>;
}

export interface TextureReport {
  readonly name: string;
  readonly outcome: 'ktx2' | 'resized-image' | 'unchanged';
  readonly sourceBytes: number;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
  readonly outputBytes: number;
  readonly outputWidth: number;
  readonly outputHeight: number;
}

/** The kind of every texture of a document, from the material slot that uses it. A texture used in two ways is a `data` map unless it is a colour map. */
export function textureKinds(document: Document): Map<Texture, TextureKind> {
  const kinds = new Map<Texture, TextureKind>();
  const set = (texture: Texture | null, kind: TextureKind): void => {
    if (texture === null) return;
    const known = kinds.get(texture);
    // A colour map must be read as sRGB, so a texture shared with a data slot keeps the colour treatment only if it is used as colour first.
    if (known === undefined || known === 'data') kinds.set(texture, kind);
  };
  for (const material of document.getRoot().listMaterials() as Material[]) {
    set(material.getBaseColorTexture(), 'color');
    set(material.getEmissiveTexture(), 'color');
    set(material.getNormalTexture(), 'normal');
    set(material.getOcclusionTexture(), 'data');
    set(material.getMetallicRoughnessTexture(), 'data');
  }
  for (const texture of document.getRoot().listTextures()) if (!kinds.has(texture)) kinds.set(texture, 'color');
  return kinds;
}

const baseName = (uri: string): string => uri.slice(uri.lastIndexOf('/') + 1);
const withKtx2Extension = (uri: string): string => uri.replace(/\.[A-Za-z0-9]+$/, '') + '.ktx2';

export interface CompressGltfOptions {
  readonly maxSize: number;
  /** File names (without folder) that stay plain images, with the size they are shrunk to. */
  readonly keepAsImage: Readonly<Record<string, number>>;
  readonly codec: Ktx2Codec;
}

/**
 * Rewrites every texture of `document` as KTX2 (glTF textures are never flipped), except those in `keepAsImage`,
 * which are shrunk and kept in their own format (PNG or JPEG). Adds the required `KHR_texture_basisu` extension. The document is changed in place.
 */
export async function compressGltfTextures(document: Document, toolkit: TextureToolkit, options: CompressGltfOptions): Promise<TextureReport[]> {
  const kinds = textureKinds(document);
  const reports: TextureReport[] = [];
  const textures = document.getRoot().listTextures();
  if (textures.length === 0) return reports;
  for (const texture of textures) {
    const image = texture.getImage();
    if (image === null) continue;
    const uri = texture.getURI();
    // Pictures inside a .glb have no file name, so their texture name stands in.
    const name = uri === '' ? texture.getName() : baseName(uri);
    const keepSize = options.keepAsImage[name];
    if (keepSize !== undefined) {
      const format = texture.getMimeType() === 'image/jpeg' ? 'jpeg' : 'png';
      const resized = await toolkit.resize(image, keepSize, format);
      texture.setImage(resized.bytes).setMimeType(`image/${format}`);
      reports.push({
        name,
        outcome: 'resized-image',
        sourceBytes: image.byteLength,
        sourceWidth: resized.sourceWidth,
        sourceHeight: resized.sourceHeight,
        outputBytes: resized.bytes.byteLength,
        outputWidth: resized.width,
        outputHeight: resized.height,
      });
      continue;
    }
    const encoded = await toolkit.encodeKtx2(image, { kind: kinds.get(texture) ?? 'color', maxSize: options.maxSize, flipY: false, codec: options.codec });
    texture.setImage(encoded.bytes).setMimeType('image/ktx2');
    if (uri !== '') texture.setURI(withKtx2Extension(uri));
    reports.push({
      name,
      outcome: 'ktx2',
      sourceBytes: image.byteLength,
      sourceWidth: encoded.sourceWidth,
      sourceHeight: encoded.sourceHeight,
      outputBytes: encoded.bytes.byteLength,
      outputWidth: encoded.width,
      outputHeight: encoded.height,
    });
  }
  if (reports.some((report) => report.outcome === 'ktx2')) document.createExtension(KHRTextureBasisu).setRequired(true);
  return reports;
}

/** Encodes one loose image file. `flipY` is for maps that three.js would flip on load (FBX and `TextureLoader` textures). */
export async function compressImage(name: string, source: Uint8Array, toolkit: TextureToolkit, job: Ktx2Job): Promise<{ readonly report: TextureReport; readonly bytes: Uint8Array }> {
  const encoded = await toolkit.encodeKtx2(source, job);
  return {
    bytes: encoded.bytes,
    report: { name, outcome: 'ktx2', sourceBytes: source.byteLength, sourceWidth: encoded.sourceWidth, sourceHeight: encoded.sourceHeight, outputBytes: encoded.bytes.byteLength, outputWidth: encoded.width, outputHeight: encoded.height },
  };
}

/** Kind of a loose map from its file name: normal maps and the metal and roughness maps are not colour. */
export function kindOfFileName(fileName: string): TextureKind {
  if (/normal/i.test(fileName)) return 'normal';
  if (/(metal|rough|occlusion|_ao)/i.test(fileName)) return 'data';
  return 'color';
}

/** GPU memory of a texture, with a full mip chain unless `mipmaps` is false: RGBA8 is 4 bytes per pixel, a 4x4 block format (BC7, ASTC 4x4) is 16 bytes per block. */
export function gpuBytes(width: number, height: number, format: 'rgba8' | 'block16', mipmaps = true): number {
  let total = 0;
  let w = width;
  let h = height;
  for (;;) {
    total += format === 'rgba8' ? w * h * 4 : Math.ceil(w / 4) * Math.ceil(h / 4) * 16;
    if (!mipmaps || (w === 1 && h === 1)) break;
    w = Math.max(1, w >> 1);
    h = Math.max(1, h >> 1);
  }
  return total;
}