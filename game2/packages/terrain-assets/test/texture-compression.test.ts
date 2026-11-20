import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { createKtx2Toolkit } from '../src/ktx2-toolkit.js';
import { compressGltfTextures, gpuBytes, kindOfFileName, textureCompressionSchema } from '../src/texture-compression.js';
import type { Ktx2Codec } from '../src/texture-compression.js';

const UASTC: Ktx2Codec = { uastcQuality: 0, etc1sQuality: 128, encoding: { color: 'uastc', data: 'uastc', normal: 'uastc' } };
const ETC1S_COLOUR: Ktx2Codec = { ...UASTC, encoding: { color: 'etc1s', data: 'etc1s', normal: 'uastc' } };

const KTX2_MAGIC = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];

async function picture(width: number, height: number): Promise<Uint8Array> {
  const raw = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i += 1) {
    raw[i * 3] = (i * 7) % 256;
    raw[i * 3 + 1] = (i * 3) % 256;
    raw[i * 3 + 2] = 128;
  }
  return new Uint8Array(await sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer());
}

const header = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

describe('compressGltfTextures', () => {
  it('writes KTX2 with mipmaps at the capped size, keeps listed files as smaller PNG, and requires KHR_texture_basisu', async () => {
    const doc = new Document();
    const buffer = doc.createBuffer();
    void buffer;
    const colour = doc.createTexture('colour').setImage(await picture(128, 64)).setMimeType('image/png').setURI('textures/Wall_baseColor.png');
    const normal = doc.createTexture('normal').setImage(await picture(64, 64)).setMimeType('image/png').setURI('textures/Wall_normal.png');
    const kept = doc.createTexture('kept').setImage(await picture(96, 96)).setMimeType('image/png').setURI('textures/Bark_baseColor.png');
    doc.createMaterial('wall').setBaseColorTexture(colour).setNormalTexture(normal);
    doc.createMaterial('bark').setBaseColorTexture(kept);

    const reports = await compressGltfTextures(doc, createKtx2Toolkit(), { maxSize: 32, keepAsImage: { 'Bark_baseColor.png': 48 }, codec: UASTC });

    expect(colour.getMimeType()).toBe('image/ktx2');
    expect(colour.getURI()).toBe('textures/Wall_baseColor.ktx2');
    expect(normal.getURI()).toBe('textures/Wall_normal.ktx2');
    const bytes = colour.getImage();
    expect(bytes).not.toBeNull();
    expect([...(bytes ?? new Uint8Array()).slice(0, 12)]).toEqual(KTX2_MAGIC);
    const view = header(bytes ?? new Uint8Array());
    expect(view.getUint32(20, true)).toBe(32);
    expect(view.getUint32(24, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(6);

    expect(kept.getMimeType()).toBe('image/png');
    expect(kept.getURI()).toBe('textures/Bark_baseColor.png');
    const keptMeta = await sharp(kept.getImage() ?? new Uint8Array()).metadata();
    expect([keptMeta.width, keptMeta.height]).toEqual([48, 48]);

    expect(doc.getRoot().listExtensionsUsed().map((extension) => extension.extensionName)).toContain('KHR_texture_basisu');
    expect(doc.getRoot().listExtensionsRequired().map((extension) => extension.extensionName)).toContain('KHR_texture_basisu');
    expect(reports.map((report) => report.outcome)).toEqual(['ktx2', 'ktx2', 'resized-image']);
    expect(reports[0]).toMatchObject({ sourceWidth: 128, sourceHeight: 64, outputWidth: 32, outputHeight: 16 });
  }, 60000);

  it('survives a write and read round trip as a glTF file', async () => {
    const doc = new Document();
    doc.createBuffer();
    const texture = doc.createTexture('t').setImage(await picture(32, 32)).setMimeType('image/png').setURI('t.png');
    doc.createMaterial('m').setBaseColorTexture(texture);
    await compressGltfTextures(doc, createKtx2Toolkit(), { maxSize: 32, keepAsImage: {}, codec: UASTC });
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    const glb = await io.writeBinary(doc);
    const back = await io.readBinary(glb);
    expect(back.getRoot().listTextures()[0]?.getMimeType()).toBe('image/ktx2');
  }, 60000);
});

describe('KTX2 encoding per kind of map', () => {
  // The KTX2 header names the supercompression at byte 44: 1 is BasisLZ (ETC1S), 2 is Zstandard (used for UASTC).
  it('writes colour maps as ETC1S and normal maps as UASTC when the codec says so', async () => {
    const doc = new Document();
    doc.createBuffer();
    const colour = doc.createTexture('colour').setImage(await picture(64, 64)).setMimeType('image/png').setURI('c.png');
    const normal = doc.createTexture('normal').setImage(await picture(64, 64)).setMimeType('image/png').setURI('n.png');
    doc.createMaterial('m').setBaseColorTexture(colour).setNormalTexture(normal);
    await compressGltfTextures(doc, createKtx2Toolkit(), { maxSize: 64, keepAsImage: {}, codec: ETC1S_COLOUR });
    expect(header(colour.getImage() ?? new Uint8Array()).getUint32(44, true)).toBe(1);
    expect(header(normal.getImage() ?? new Uint8Array()).getUint32(44, true)).toBe(2);
  }, 60000);
});

describe('helpers', () => {
  it('sizes a mip chain', () => {
    expect(gpuBytes(4, 4, 'rgba8')).toBe(64 + 16 + 4);
    expect(gpuBytes(4, 4, 'block16')).toBe(48);
    expect(gpuBytes(2048, 2048, 'rgba8') / gpuBytes(2048, 2048, 'block16')).toBeCloseTo(4, 1);
  });

  it('tells normal, data and colour maps apart by file name', () => {
    expect(kindOfFileName('m16_M16A3_Normal.png')).toBe('normal');
    expect(kindOfFileName('glove_hardknuckle_Normal_OpenGL.png')).toBe('normal');
    expect(kindOfFileName('m16_M16A3_Metallic.png')).toBe('data');
    expect(kindOfFileName('m16_M16A3_Roughness.png')).toBe('data');
    expect(kindOfFileName('m16_M16A3_BaseColor.png')).toBe('color');
  });

  it('accepts the shipped config shape and rejects unknown keys', () => {
    const ok = { version: 2, uastcQuality: 2, etc1sQuality: 230, encoding: { color: 'etc1s', data: 'etc1s', normal: 'uastc' }, terrain: { maxSize: 2048, keepAsImage: {} }, trees: { maxSize: 1024, keepAsImage: { bark: 1024 } }, animals: { maxSize: 1024 }, firstPerson: { maxSize: 2048 }, rifle: { maxSize: 1024 }, panorama: { maxSize: 2048 } };
    expect(textureCompressionSchema.safeParse(ok).success).toBe(true);
    expect(textureCompressionSchema.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    expect(textureCompressionSchema.safeParse({ ...ok, encoding: { ...ok.encoding, normal: 'jpeg' } }).success).toBe(false);
    const shipped: unknown = JSON.parse(readFileSync(new URL('../../../config/texture-compression.json', import.meta.url), 'utf8'));
    expect(textureCompressionSchema.safeParse(shipped).success).toBe(true);
  });
});
