import { BufferAttribute, CanvasTexture, CircleGeometry, Matrix3, Matrix4, Mesh, MeshStandardMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Vector3 } from 'three';
import type { BufferGeometry, Material, SkinnedMesh, Texture } from 'three';

/** A picture the skin can read. */
export type SkinImage = CanvasImageSource & { readonly width: number; readonly height: number };

/** The pictures that make the snake look real: its scale pattern and one eye. */
export interface SnakeSkinImages {
  /** A tile of scales, the same left and right of its middle column: the middle runs along the back, the edges under the belly. */
  readonly body: SkinImage;
  /** An eye seen from the front, centred, on a plain background. */
  readonly eye: SkinImage;
}

type Rgb = readonly [number, number, number];

/**
 * Colours of the low-poly model's palette that are not skin: the inside of the mouth, the fangs and the tongue keep
 * their palette colour. The eye is the palette's grey, which the eye pictures cover.
 */
const MOUTH_COLOURS: readonly Rgb[] = [
  [245, 166, 131],
  [229, 229, 229],
  [45, 0, 75],
];
const EYE_COLOUR: Rgb = [191, 191, 191];
/** Multiplies the palette colours of the mouth (linear 0..1). */
const MOUTH_TONE: Rgb = [0.62, 0.45, 0.42];
const COLOUR_TOLERANCE = 12;

/** Lengthwise slices (model units) in which the middle of the body is measured, and how many on each side smooth it. */
const SLICE = 0.02;
const SMOOTH_SLICES = 3;
/** Closer to the middle than this share of the slice's half thickness, a vertex takes its angle from its normal. */
const NEAR_MIDDLE = 0.3;
/** Cream of the belly scales, blended in from the flanks downward. */
const BELLY: Rgb = [214, 196, 158];
/** Distance from the back (0) to the belly (1) where the cream starts and where it is complete. */
const BELLY_START = 0.6;
const BELLY_FULL = 0.86;
/** The scale tile is drawn this many times round the body, so the scales are small enough for a snake of this size. */
const TILES_AROUND = 1;
/** The eye picture's circle reaches this share of the picture's half width; outside it is the background. */
const EYE_IMAGE_RADIUS = 0.4;
/** The eye discs are a little larger than the model's eye, and stand just off the head. */
const EYE_SCALE = 1.25;
const EYE_LIFT = 0.003;
const MIN_EYE_RADIUS = 0.012;

const close = (a: Rgb, b: Rgb): boolean => Math.abs(a[0] - b[0]) <= COLOUR_TOLERANCE && Math.abs(a[1] - b[1]) <= COLOUR_TOLERANCE && Math.abs(a[2] - b[2]) <= COLOUR_TOLERANCE;
const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function canvas(width: number, height: number): HTMLCanvasElement {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return element;
}

interface Pixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** Reads a picture into RGBA bytes. */
function pixels(image: SkinImage): Pixels {
  const surface = canvas(image.width, image.height);
  const context = surface.getContext('2d', { willReadFrequently: true });
  if (context === null) throw new Error('no 2D canvas');
  context.drawImage(image, 0, 0);
  return { width: image.width, height: image.height, data: context.getImageData(0, 0, image.width, image.height).data };
}

/** The scale tile with a cream belly blended in toward its left and right edges (the underside of the snake). */
function bodyTexture(image: SkinImage): Texture {
  const source = pixels(image);
  const surface = canvas(source.width, source.height);
  const context = surface.getContext('2d');
  if (context === null) throw new Error('no 2D canvas');
  const out = context.createImageData(source.width, source.height);
  for (let x = 0; x < source.width; x += 1) {
    // 0 on the back (the middle column), 1 under the belly (both edges).
    const around = Math.abs((x + 0.5) / source.width - 0.5) * 2;
    const belly = smoothstep(BELLY_START, BELLY_FULL, around);
    for (let y = 0; y < source.height; y += 1) {
      const i = (y * source.width + x) * 4;
      const r = source.data[i] ?? 0;
      const g = source.data[i + 1] ?? 0;
      const b = source.data[i + 2] ?? 0;
      // The belly keeps the scale outlines of the picture as shading.
      const shade = 0.7 + 0.3 * ((r + g + b) / 765);
      out.data[i] = Math.round(r * (1 - belly) + BELLY[0] * shade * belly);
      out.data[i + 1] = Math.round(g * (1 - belly) + BELLY[1] * shade * belly);
      out.data[i + 2] = Math.round(b * (1 - belly) + BELLY[2] * shade * belly);
      out.data[i + 3] = 255;
    }
  }
  context.putImageData(out, 0, 0);
  const texture = new CanvasTexture(surface);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.anisotropy = 4;
  // The skin is laid out in the second UV set; the first keeps the palette for the mouth.
  texture.channel = 1;
  return texture;
}

/** The eye picture as a texture for the eye discs. */
function eyeTexture(image: SkinImage): Texture {
  const surface = canvas(image.width, image.height);
  const context = surface.getContext('2d');
  if (context === null) throw new Error('no 2D canvas');
  context.drawImage(image, 0, 0);
  const texture = new CanvasTexture(surface);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/**
 * Lays the scale picture around the body like a sleeve, as a second UV set. The model is straight along -Z in its bind
 * pose, so the position along Z gives the picture's height and the angle round the body (0 on the back, which is +Y)
 * its width. The tile repeats along the body with the picture's own proportions at the body's average girth.
 */
function sleeveUvs(geometry: BufferGeometry, aspect: number): BufferAttribute {
  const positions = geometry.getAttribute('position');
  const count = positions.count;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < count; i += 1) {
    minZ = Math.min(minZ, positions.getZ(i));
    maxZ = Math.max(maxZ, positions.getZ(i));
  }
  const slices = Math.max(1, Math.ceil((maxZ - minZ) / SLICE));
  const stats = Array.from({ length: slices }, () => ({ minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity }));
  const sliceOf = (z: number): number => Math.min(slices - 1, Math.max(0, Math.floor((z - minZ) / SLICE)));
  for (let i = 0; i < count; i += 1) {
    const s = stats[sliceOf(positions.getZ(i))];
    if (s === undefined) continue;
    const x = positions.getX(i);
    const y = positions.getY(i);
    s.minX = Math.min(s.minX, x);
    s.maxX = Math.max(s.maxX, x);
    s.minY = Math.min(s.minY, y);
    s.maxY = Math.max(s.maxY, y);
  }
  let girth = 0;
  let measured = 0;
  for (const s of stats) {
    if (!Number.isFinite(s.minX)) continue;
    // Ramanujan's ellipse circumference.
    const a = (s.maxX - s.minX) / 2;
    const b = (s.maxY - s.minY) / 2;
    girth += Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
    measured += 1;
  }
  const circumference = measured > 0 ? girth / measured : 1;
  // Height of one tile along the body, in model units: the picture keeps its proportions round the average girth.
  const tileLength = (circumference / TILES_AROUND) * aspect;
  // The middle of each slice, smoothed over its neighbours: a slice that holds only a few vertices has a poor middle.
  const middles = stats.map((_, index) => {
    let x = 0;
    let y = 0;
    let n = 0;
    for (let k = index - SMOOTH_SLICES; k <= index + SMOOTH_SLICES; k += 1) {
      const s = stats[k];
      if (s === undefined || !Number.isFinite(s.minX)) continue;
      x += (s.minX + s.maxX) / 2;
      y += (s.minY + s.maxY) / 2;
      n += 1;
    }
    const s = stats[index];
    const half = s === undefined || !Number.isFinite(s.minY) ? 0 : Math.min(s.maxX - s.minX, s.maxY - s.minY) / 2;
    return { x: n > 0 ? x / n : 0, y: n > 0 ? y / n : 0, half };
  });
  const normals = geometry.getAttribute('normal');
  const uv = new Float32Array(count * 2);
  for (let i = 0; i < count; i += 1) {
    const middle = middles[sliceOf(positions.getZ(i))] ?? { x: 0, y: 0, half: 0 };
    const dx = positions.getX(i) - middle.x;
    const dy = positions.getY(i) - middle.y;
    // A vertex close to the middle (the tip of the snout or the tail) has no clear angle: its normal says where it faces.
    const nearMiddle = Math.hypot(dx, dy) < NEAR_MIDDLE * middle.half && normals !== undefined;
    const angle = nearMiddle ? Math.atan2(normals.getX(i), normals.getY(i)) : Math.atan2(dx, dy);
    // The pattern is the same on both sides of the back, so both flanks use its right half, mirrored: then the
    // picture never jumps from one edge to the other inside a triangle under the belly, which would show as a stripe.
    uv[i * 2] = (0.5 + Math.abs(angle) / (Math.PI * 2)) * TILES_AROUND;
    uv[i * 2 + 1] = (maxZ - positions.getZ(i)) / tileLength;
  }
  return new BufferAttribute(uv, 2);
}

/** The palette colour of every vertex, read at its first UV set. */
function paletteColours(geometry: BufferGeometry, palette: Pixels): Rgb[] {
  const uv = geometry.getAttribute('uv');
  const colours: Rgb[] = [];
  for (let i = 0; i < uv.count; i += 1) {
    const x = Math.min(palette.width - 1, Math.max(0, Math.floor(uv.getX(i) * palette.width)));
    const y = Math.min(palette.height - 1, Math.max(0, Math.floor(uv.getY(i) * palette.height)));
    const at = (y * palette.width + x) * 4;
    colours.push([palette.data[at] ?? 0, palette.data[at + 1] ?? 0, palette.data[at + 2] ?? 0]);
  }
  return colours;
}

/**
 * Puts the mouth triangles (all three corners in a mouth colour) in a second draw group that keeps the palette
 * material; everything else is skin.
 */
function splitMouth(geometry: BufferGeometry, colours: readonly Rgb[]): void {
  const index = geometry.getIndex();
  if (index === null) {
    geometry.clearGroups();
    geometry.addGroup(0, geometry.getAttribute('position').count, 0);
    return;
  }
  const mouth = (vertex: number): boolean => {
    const colour = colours[vertex];
    return colour !== undefined && MOUTH_COLOURS.some((m) => close(colour, m));
  };
  const skin: number[] = [];
  const inner: number[] = [];
  for (let t = 0; t + 2 < index.count; t += 3) {
    const a = index.getX(t);
    const b = index.getX(t + 1);
    const c = index.getX(t + 2);
    (mouth(a) && mouth(b) && mouth(c) ? inner : skin).push(a, b, c);
  }
  geometry.setIndex([...skin, ...inner]);
  geometry.clearGroups();
  geometry.addGroup(0, skin.length, 0);
  if (inner.length > 0) geometry.addGroup(skin.length, inner.length, 1);
}

/**
 * Centre, outward direction and size of each eye (the palette's grey patches, one each side), in the mesh's bind
 * space, and the bone that carries most of its skin weight.
 */
function findEyes(geometry: BufferGeometry, colours: readonly Rgb[]): { centre: Vector3; normal: Vector3; radius: number; bone: number }[] {
  const positions = geometry.getAttribute('position');
  const normals = geometry.getAttribute('normal');
  const skinIndex = geometry.getAttribute('skinIndex');
  const skinWeight = geometry.getAttribute('skinWeight');
  const sides = [-1, 1].map(() => ({ centre: new Vector3(), normal: new Vector3(), n: 0, points: [] as Vector3[], weights: new Map<number, number>() }));
  for (let i = 0; i < positions.count; i += 1) {
    const colour = colours[i];
    if (colour === undefined || !close(colour, EYE_COLOUR)) continue;
    const side = sides[positions.getX(i) < 0 ? 0 : 1];
    if (side === undefined) continue;
    const point = new Vector3(positions.getX(i), positions.getY(i), positions.getZ(i));
    side.centre.add(point);
    side.points.push(point);
    if (normals !== undefined) side.normal.add(new Vector3(normals.getX(i), normals.getY(i), normals.getZ(i)));
    if (skinIndex !== undefined && skinWeight !== undefined) {
      for (let k = 0; k < 4; k += 1) {
        const bone = skinIndex.getComponent(i, k);
        side.weights.set(bone, (side.weights.get(bone) ?? 0) + skinWeight.getComponent(i, k));
      }
    }
    side.n += 1;
  }
  return sides
    .filter((side) => side.n > 0)
    .map((side) => {
      const centre = side.centre.divideScalar(side.n);
      const radius = Math.max(MIN_EYE_RADIUS, ...side.points.map((p) => p.distanceTo(centre)));
      const normal = side.normal.lengthSq() > 0 ? side.normal.normalize() : new Vector3(Math.sign(centre.x) || 1, 0, 0);
      const bone = [...side.weights].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
      return { centre, normal, radius: radius * EYE_SCALE, bone };
    });
}

/**
 * Gives the snake its scales and eyes: the scale picture (with a cream belly) laid round the body in a second UV set,
 * a slight relief from the same picture, the mouth kept in the model's palette, and an eye disc on each side of the
 * head, fixed to the head bone so it follows every animation. Changes the shared geometry and material once, before
 * the bodies are cloned.
 */
export function applySnakeSkin(skinned: SkinnedMesh, images: SnakeSkinImages): void {
  const geometry = skinned.geometry;
  const palette = skinned.material as MeshStandardMaterial;
  const paletteImage = palette.map?.image as SkinImage | undefined;
  const colours = paletteImage === undefined ? [] : paletteColours(geometry, pixels(paletteImage));

  geometry.setAttribute('uv1', sleeveUvs(geometry, images.body.height / images.body.width));
  const skinMap = bodyTexture(images.body);
  const skin = new MeshStandardMaterial({
    name: 'snake-skin',
    map: skinMap,
    bumpMap: skinMap,
    bumpScale: 1.5,
    roughness: 0.42,
    metalness: 0,
    side: palette.side,
  });
  splitMouth(geometry, colours);
  // The cartoon pink of the mouth, toned down to sit with the real scales.
  palette.color.setRGB(MOUTH_TONE[0], MOUTH_TONE[1], MOUTH_TONE[2]);
  skinned.material = [skin, palette] as Material[];

  const eyeMaterial = new MeshStandardMaterial({ name: 'snake-eye', map: eyeTexture(images.eye), roughness: 0.7, metalness: 0, emissive: 0x1a0c00 });
  // A flat glossy disc mirrors the sun as one white blot that hides the eye; a duller one keeps the picture.
  for (const eye of findEyes(geometry, colours)) {
    // The disc rides on the bone that moves the model's own eye most, so the two never part when the jaw opens.
    const boneIndex = eye.bone;
    const bone = skinned.skeleton.bones[boneIndex];
    const inverse = skinned.skeleton.boneInverses[boneIndex];
    if (bone === undefined || inverse === undefined) continue;
    // From the mesh's bind space into that bone's own space.
    const toHead = new Matrix4().multiplyMatrices(inverse, skinned.bindMatrix);
    const turnToHead = new Matrix3().setFromMatrix4(toHead);
    const disc = new CircleGeometry(eye.radius, 24);
    // Only the round eye in the middle of the picture, not its background.
    const uv = disc.getAttribute('uv');
    for (let i = 0; i < uv.count; i += 1) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * EYE_IMAGE_RADIUS * 2, 0.5 + (uv.getY(i) - 0.5) * EYE_IMAGE_RADIUS * 2);
    const mesh = new Mesh(disc, eyeMaterial);
    mesh.name = 'snake-eye';
    mesh.frustumCulled = false;
    const normal = eye.normal.clone().applyMatrix3(turnToHead).normalize();
    mesh.position.copy(eye.centre.clone().applyMatrix4(toHead)).addScaledVector(normal, EYE_LIFT);
    // The disc faces +Z; turn it to look out of the head, and size it as the bind space maps into the bone's space.
    mesh.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), normal));
    const scale = new Vector3().setFromMatrixScale(toHead);
    mesh.scale.set(scale.x === 0 ? 1 : scale.x, scale.y === 0 ? 1 : scale.y, scale.z === 0 ? 1 : scale.z);
    bone.add(mesh);
  }
}
