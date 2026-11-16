import type { Texture } from 'three';

/** Shrinks a very large picture after loading. The picture is not used until the first draw, so nothing is uploaded at full size. */
export function shrinkTexture(doc: Document, texture: Texture, maxSize: number): void {
  const image = texture.image as (CanvasImageSource & { width: number; height: number; close?: () => void }) | null | undefined;
  if (image === null || image === undefined) return;
  const largest = Math.max(image.width, image.height);
  if (largest <= maxSize) return;
  const scale = maxSize / largest;
  const canvas = doc.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext('2d');
  if (context === null) return;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  texture.image = canvas;
  texture.needsUpdate = true;
  image.close?.();
}
