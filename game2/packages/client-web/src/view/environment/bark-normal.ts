import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter } from 'three';
import type { Texture } from 'three';

/**
 * Builds a relief map from the bark picture: dark cracks become grooves, light ridges stand out.
 * The model ships bark with colour only, which makes trunks look flat.
 */
export function createBarkNormalMap(doc: Document, source: Texture, maxSize: number, strength: number, anisotropy: number): CanvasTexture | undefined {
  const image = source.image as (CanvasImageSource & { width: number; height: number }) | null | undefined;
  if (image === null || image === undefined) return undefined;
  const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
  const width = Math.max(2, Math.round(image.width * scale));
  const height = Math.max(2, Math.round(image.height * scale));
  const input = doc.createElement('canvas');
  input.width = width;
  input.height = height;
  const context = input.getContext('2d', { willReadFrequently: true });
  if (context === null) return undefined;
  context.drawImage(image, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;

  const luminance = new Float32Array(width * height);
  for (let i = 0; i < luminance.length; i += 1) {
    luminance[i] = ((pixels[i * 4] ?? 0) * 0.299 + (pixels[i * 4 + 1] ?? 0) * 0.587 + (pixels[i * 4 + 2] ?? 0) * 0.114) / 255;
  }
  const at = (x: number, y: number): number => luminance[((y + height) % height) * width + ((x + width) % width)] ?? 0;

  const output = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const dx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const dy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      const nx = -dx * strength;
      const ny = dy * strength;
      const length = Math.hypot(nx, ny, 1);
      const o = (y * width + x) * 4;
      output.data[o] = Math.round((nx / length * 0.5 + 0.5) * 255);
      output.data[o + 1] = Math.round((ny / length * 0.5 + 0.5) * 255);
      output.data[o + 2] = Math.round((1 / length * 0.5 + 0.5) * 255);
      output.data[o + 3] = 255;
    }
  }
  const canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const target = canvas.getContext('2d');
  if (target === null) return undefined;
  target.putImageData(output, 0, 0);

  const texture = new CanvasTexture(canvas);
  texture.flipY = source.flipY;
  texture.wrapS = source.wrapS;
  texture.wrapT = source.wrapT;
  texture.anisotropy = anisotropy;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  return texture;
}
