import { BoxGeometry, BufferGeometry, Float32BufferAttribute, PlaneGeometry } from 'three';

/** Palette sample point on the shared colormap texture. */
export interface SwatchUv {
  readonly u: number;
  readonly v: number;
}

function pointUvs(geometry: BufferGeometry, swatch: SwatchUv): void {
  const count = geometry.getAttribute('position').count;
  const uvs = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    uvs[i * 2] = swatch.u;
    uvs[i * 2 + 1] = swatch.v;
  }
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
}

/** Box of the given size in metres (X, Y, Z), 24 vertices and 12 triangles, every UV on the swatch. */
export function createBoxGeometry(
  width: number,
  height: number,
  depth: number,
  swatch: SwatchUv,
): BufferGeometry {
  const geometry = new BoxGeometry(width, height, depth);
  pointUvs(geometry, swatch);
  return geometry;
}

/** Flat tile in the X and Z plane at Y equal to 0 facing +Y, 2 triangles, every UV on the swatch. */
export function createPlaneGeometry(
  width: number,
  depth: number,
  swatch: SwatchUv,
): BufferGeometry {
  const geometry = new PlaneGeometry(width, depth);
  geometry.rotateX(-Math.PI / 2);
  pointUvs(geometry, swatch);
  return geometry;
}
