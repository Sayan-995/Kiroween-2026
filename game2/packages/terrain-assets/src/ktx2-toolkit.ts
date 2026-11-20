// The shipped TextureToolkit: libvips (sharp) reads and shrinks the pictures, basis_universal (ktx2-encoder) writes the KTX2 files.
import { encodeToKTX2 } from 'ktx2-encoder';
import sharp from 'sharp';
import type { EncodedTexture, Ktx2Job, TextureToolkit } from './texture-compression.js';

interface Decoded {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly sourceWidth: number;
  readonly sourceHeight: number;
}

/** Reads any picture as 8-bit sRGB RGBA, shrunk so that the longest side is at most `maxSize`. */
async function decode(source: Uint8Array, maxSize: number): Promise<Decoded> {
  const meta = await sharp(source).metadata();
  const sourceWidth = meta.width ?? 0;
  const sourceHeight = meta.height ?? 0;
  const { data, info } = await sharp(source)
    .resize({ width: maxSize, height: maxSize, fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .ensureAlpha()
    .raw({ depth: 'uchar' })
    .toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height, sourceWidth, sourceHeight };
}

export function createKtx2Toolkit(): TextureToolkit {
  return {
    async resize(source: Uint8Array, maxSize: number, format: 'png' | 'jpeg'): Promise<EncodedTexture> {
      const meta = await sharp(source).metadata();
      const resized = sharp(source).resize({ width: maxSize, height: maxSize, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb');
      const { data, info } = await (format === 'png' ? resized.png({ compressionLevel: 9, adaptiveFiltering: true }) : resized.jpeg({ quality: 90, mozjpeg: true })).toBuffer({ resolveWithObject: true });
      return { bytes: new Uint8Array(data.buffer, data.byteOffset, data.byteLength), width: info.width, height: info.height, sourceWidth: meta.width ?? 0, sourceHeight: meta.height ?? 0 };
    },
    async encodeKtx2(source: Uint8Array, job: Ktx2Job): Promise<EncodedTexture> {
      let seen: Decoded | undefined;
      const uastc = job.codec.encoding[job.kind] === 'uastc';
      const bytes = await encodeToKTX2(source, {
        isUASTC: uastc,
        // Effort 2 of 6 for ETC1S: the higher levels take several times longer for a hardly smaller file.
        ...(uastc ? { uastcLDRQualityLevel: job.codec.uastcQuality } : { qualityLevel: job.codec.etc1sQuality, compressionLevel: 2 }),
        needSupercompression: true,
        generateMipmap: true,
        isYFlip: job.flipY,
        isNormalMap: job.kind === 'normal',
        isPerceptual: job.kind === 'color',
        isSetKTX2SRGBTransferFunc: job.kind === 'color',
        imageDecoder: async (buffer: Uint8Array) => {
          seen = await decode(buffer, job.maxSize);
          return { data: seen.data, width: seen.width, height: seen.height };
        },
      });
      if (seen === undefined) throw new Error('The KTX2 encoder did not read the image');
      return { bytes, width: seen.width, height: seen.height, sourceWidth: seen.sourceWidth, sourceHeight: seen.sourceHeight };
    },
  };
}
