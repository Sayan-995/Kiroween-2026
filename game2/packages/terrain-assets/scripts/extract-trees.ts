// Cuts a few trees out of the "Low Poly Tree Scene Free" pack (assets/greenary) into one small tree file for the client,
// with three levels of detail per tree. Usage: pnpm assets:trees
// Writes game2/packages/client-web/public/assets/trees/trees.glb and its license text.
import { Document, NodeIO } from '@gltf-transform/core';
import type { Material, Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const game2 = resolve(here, '..', '..', '..');
const source = resolve(game2, '..', 'assets', 'greenary');
const target = join(game2, 'packages', 'client-web', 'public', 'assets', 'trees');

/** Bark node and leaf node of each chosen tree, by node name in the pack. */
const TREES: readonly (readonly [string, string])[] = [
  // Broadleaf trees with many branches.
  ...[5340, 5348, 5352, 5356, 5360, 5396, 5400, 5404, 5416].map((id): readonly [string, string] => [`Object_${id}`, `Object_${id + 2}`]),
  // Lighter trees with a thin trunk.
  ...[5344, 5368, 5372, 5376, 5384].map((id): readonly [string, string] => [`Object_${id}`, `Object_${id + 2}`]),
];

/** Radius and height in metres of the stumps. Radius matches STUMP_RADIUS in the client's tree-forest.ts. */
const STUMPS: readonly (readonly [number, number])[] = [
  [0.26, 0.6],
  [0.26, 1.2],
];

/** Share of leaf pieces kept, and the height share of the trunk kept, per level of detail. */
const LEVELS = [
  { leaves: 0.6, trunk: 1 },
  { leaves: 0.3, trunk: 0.35 },
  { leaves: 0.2, trunk: 0.2 },
] as const;

interface Raw {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint32Array;
}

function fail(message: string): never {
  console.error(`extract-trees failed: ${message}`);
  process.exit(1);
}

function readNode(node: Node): Raw {
  const mesh = node.getMesh();
  const primitive = mesh?.listPrimitives()[0];
  const position = primitive?.getAttribute('POSITION')?.getArray();
  const normal = primitive?.getAttribute('NORMAL')?.getArray();
  const uv = primitive?.getAttribute('TEXCOORD_0')?.getArray();
  const index = primitive?.getIndices()?.getArray();
  if (position === undefined || position === null || normal === undefined || normal === null || uv === undefined || uv === null || index === undefined || index === null) {
    fail(`node ${node.getName()} lacks position, normal, uv or index data`);
  }
  const m = node.getWorldMatrix();
  const out = new Float32Array(position.length);
  const outNormal = new Float32Array(normal.length);
  for (let i = 0; i < position.length; i += 3) {
    const x = position[i] ?? 0;
    const y = position[i + 1] ?? 0;
    const z = position[i + 2] ?? 0;
    out[i] = (m[0] ?? 0) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z + (m[12] ?? 0);
    out[i + 1] = (m[1] ?? 0) * x + (m[5] ?? 0) * y + (m[9] ?? 0) * z + (m[13] ?? 0);
    out[i + 2] = (m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 0) * z + (m[14] ?? 0);
    const nx = normal[i] ?? 0;
    const ny = normal[i + 1] ?? 0;
    const nz = normal[i + 2] ?? 0;
    const tx = (m[0] ?? 0) * nx + (m[4] ?? 0) * ny + (m[8] ?? 0) * nz;
    const ty = (m[1] ?? 0) * nx + (m[5] ?? 0) * ny + (m[9] ?? 0) * nz;
    const tz = (m[2] ?? 0) * nx + (m[6] ?? 0) * ny + (m[10] ?? 0) * nz;
    const len = Math.hypot(tx, ty, tz) || 1;
    outNormal[i] = tx / len;
    outNormal[i + 1] = ty / len;
    outNormal[i + 2] = tz / len;
  }
  return { position: out, normal: outNormal, uv: Float32Array.from(uv), index: Uint32Array.from(index) };
}

/** Keeps the triangles for which `keep` is true and drops unused vertices. */
function subset(raw: Raw, keep: (a: number, b: number, c: number) => boolean): Raw {
  const remap = new Int32Array(raw.position.length / 3).fill(-1);
  const kept: number[] = [];
  const index: number[] = [];
  const take = (v: number): number => {
    let at = remap[v] ?? -1;
    if (at < 0) {
      at = kept.length;
      remap[v] = at;
      kept.push(v);
    }
    return at;
  };
  for (let i = 0; i + 2 < raw.index.length; i += 3) {
    const a = raw.index[i] ?? 0;
    const b = raw.index[i + 1] ?? 0;
    const c = raw.index[i + 2] ?? 0;
    if (keep(a, b, c)) index.push(take(a), take(b), take(c));
  }
  const position = new Float32Array(kept.length * 3);
  const normal = new Float32Array(kept.length * 3);
  const uv = new Float32Array(kept.length * 2);
  kept.forEach((v, n) => {
    position.set(raw.position.subarray(v * 3, v * 3 + 3), n * 3);
    normal.set(raw.normal.subarray(v * 3, v * 3 + 3), n * 3);
    uv.set(raw.uv.subarray(v * 2, v * 2 + 2), n * 2);
  });
  return { position, normal, uv, index: Uint32Array.from(index) };
}

/** Group id of every vertex: vertices joined by a triangle share a group. */
function components(raw: Raw): Int32Array {
  const count = raw.position.length / 3;
  const parent = new Int32Array(count);
  for (let i = 0; i < count; i += 1) parent[i] = i;
  const find = (v: number): number => {
    let root = v;
    while ((parent[root] ?? root) !== root) root = parent[root] ?? root;
    let walk = v;
    while ((parent[walk] ?? walk) !== root) {
      const next = parent[walk] ?? root;
      parent[walk] = root;
      walk = next;
    }
    return root;
  };
  for (let i = 0; i + 2 < raw.index.length; i += 3) {
    const a = find(raw.index[i] ?? 0);
    for (const v of [raw.index[i + 1] ?? 0, raw.index[i + 2] ?? 0]) {
      const b = find(v);
      if (b !== a) parent[b] = a;
    }
  }
  const labels = new Int32Array(count);
  for (let i = 0; i < count; i += 1) labels[i] = find(i);
  return labels;
}

function hash01(n: number): number {
  let h = Math.imul(n + 1, 0x9e3779b1) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

interface Placed {
  bark: Raw;
  leaves: Raw;
  height: number;
}

/** Moves the tree so its trunk root is at the origin, standing on y = 0. */
function recentre(bark: Raw, leaves: Raw): Placed {
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < bark.position.length; i += 3) minY = Math.min(minY, bark.position[i] ?? 0);
  for (const raw of [bark, leaves]) for (let i = 1; i < raw.position.length; i += 3) maxY = Math.max(maxY, raw.position[i] ?? 0);
  let sx = 0;
  let sz = 0;
  let n = 0;
  for (let i = 0; i < bark.position.length; i += 3) {
    if ((bark.position[i + 1] ?? 0) < minY + 0.4) {
      sx += bark.position[i] ?? 0;
      sz += bark.position[i + 2] ?? 0;
      n += 1;
    }
  }
  const cx = sx / Math.max(1, n);
  const cz = sz / Math.max(1, n);
  // The root sinks a little below the ground, so it does not float on slopes.
  const lift = minY + 0.25;
  for (const raw of [bark, leaves]) {
    for (let i = 0; i < raw.position.length; i += 3) {
      raw.position[i] = (raw.position[i] ?? 0) - cx;
      raw.position[i + 1] = (raw.position[i + 1] ?? 0) - lift;
      raw.position[i + 2] = (raw.position[i + 2] ?? 0) - cz;
    }
  }
  return { bark, leaves, height: maxY - lift };
}

/** How much clear trunk there is below the crown, as a share of the tree height, and how much extra height is added by lifting the crown. */
const CLEAR_TRUNK = 0.18;
const EXTRA_HEIGHT = 0.1;

/** Radius of the trunk near the ground. */
function trunkRadius(bark: Raw): number {
  let radius = 0.05;
  for (let i = 0; i < bark.position.length; i += 3) {
    if ((bark.position[i + 1] ?? 0) < 0.5) radius = Math.max(radius, Math.hypot(bark.position[i] ?? 0, bark.position[i + 2] ?? 0));
  }
  return radius;
}

/**
 * The pack's trees carry leaves almost down to the ground. Drops the low branches and leaf pieces, stretches the bare trunk,
 * and lifts everything above it, so the trunk shows.
 */
function liftCrown(placed: Placed): Placed {
  const cut = placed.height * CLEAR_TRUNK;
  const add = placed.height * EXTRA_HEIGHT;
  const reach = trunkRadius(placed.bark) * 1.8 + 0.1;
  const radial = (raw: Raw, v: number): number => Math.hypot(raw.position[v * 3] ?? 0, raw.position[v * 3 + 2] ?? 0);
  const high = (raw: Raw, v: number): number => raw.position[v * 3 + 1] ?? 0;
  const bark = subset(placed.bark, (a, b, c) => {
    const lowest = Math.max(high(placed.bark, a), high(placed.bark, b), high(placed.bark, c));
    const nearest = Math.min(radial(placed.bark, a), radial(placed.bark, b), radial(placed.bark, c));
    return !(lowest < cut && nearest > reach);
  });
  const stretch = (cut + add) / cut;
  for (let v = 0; v < bark.position.length / 3; v += 1) {
    const y = bark.position[v * 3 + 1] ?? 0;
    bark.position[v * 3 + 1] = y <= cut ? y * stretch : y + add;
  }
  const labels = components(placed.leaves);
  const sums = new Map<number, { y: number; n: number }>();
  for (let v = 0; v < labels.length; v += 1) {
    const entry = sums.get(labels[v] ?? 0) ?? { y: 0, n: 0 };
    entry.y += high(placed.leaves, v);
    entry.n += 1;
    sums.set(labels[v] ?? 0, entry);
  }
  const isHigh = (label: number): boolean => {
    const entry = sums.get(label);
    return entry !== undefined && entry.y / entry.n >= cut;
  };
  for (let v = 0; v < labels.length; v += 1) {
    if (isHigh(labels[v] ?? 0)) placed.leaves.position[v * 3 + 1] = high(placed.leaves, v) + add;
  }
  const leaves = subset(placed.leaves, (a) => isHigh(labels[a] ?? 0));
  return { bark, leaves, height: placed.height + add };
}

/** A short, slightly tapered trunk with a flat top, for the spots that have no tree. */
function makeStump(radius: number, height: number, sides: number): Raw {
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const bottom = -0.25;
  for (let ring = 0; ring < 2; ring += 1) {
    const r = ring === 0 ? radius * 1.2 : radius * 0.85;
    const y = ring === 0 ? bottom : height;
    for (let s = 0; s <= sides; s += 1) {
      const angle = (s / sides) * Math.PI * 2;
      position.push(Math.cos(angle) * r, y, Math.sin(angle) * r);
      normal.push(Math.cos(angle), 0.1, Math.sin(angle));
      uv.push((s / sides) * 0.5, y * 0.3);
    }
  }
  for (let s = 0; s < sides; s += 1) {
    const a = s;
    const b = s + 1;
    const c = sides + 1 + s;
    const d = sides + 2 + s;
    index.push(a, c, b, b, c, d);
  }
  const centre = position.length / 3;
  position.push(0, height, 0);
  normal.push(0, 1, 0);
  uv.push(0.2, 0.2);
  for (let s = 0; s < sides; s += 1) index.push(centre, sides + 2 + s, sides + 1 + s);
  return { position: Float32Array.from(position), normal: Float32Array.from(normal), uv: Float32Array.from(uv), index: Uint32Array.from(index) };
}
/** Keeps a share of the leaf pieces and enlarges the kept ones so the crown keeps its volume. */
function thinLeaves(leaves: Raw, share: number): Raw {
  if (share >= 1) return leaves;
  const labels = components(leaves);
  const keepLabel = new Map<number, boolean>();
  const isKept = (label: number): boolean => {
    let known = keepLabel.get(label);
    if (known === undefined) {
      known = hash01(label) < share;
      keepLabel.set(label, known);
    }
    return known;
  };
  const thinned = subset(leaves, (a) => isKept(labels[a] ?? 0));
  const thinnedLabels = components(thinned);
  const sums = new Map<number, { x: number; y: number; z: number; n: number }>();
  for (let v = 0; v < thinnedLabels.length; v += 1) {
    const label = thinnedLabels[v] ?? 0;
    const entry = sums.get(label) ?? { x: 0, y: 0, z: 0, n: 0 };
    entry.x += thinned.position[v * 3] ?? 0;
    entry.y += thinned.position[v * 3 + 1] ?? 0;
    entry.z += thinned.position[v * 3 + 2] ?? 0;
    entry.n += 1;
    sums.set(label, entry);
  }
  const grow = Math.min(2.4, 1 / Math.sqrt(share));
  for (let v = 0; v < thinnedLabels.length; v += 1) {
    const entry = sums.get(thinnedLabels[v] ?? 0);
    if (entry === undefined) continue;
    const cx = entry.x / entry.n;
    const cy = entry.y / entry.n;
    const cz = entry.z / entry.n;
    thinned.position[v * 3] = cx + ((thinned.position[v * 3] ?? 0) - cx) * grow;
    thinned.position[v * 3 + 1] = cy + ((thinned.position[v * 3 + 1] ?? 0) - cy) * grow;
    thinned.position[v * 3 + 2] = cz + ((thinned.position[v * 3 + 2] ?? 0) - cz) * grow;
  }
  return thinned;
}

/** Normals that bend away from the middle of the crown, so the crown shades as one round mass, and a darker shade low and inside. */
function shadeLeaves(leaves: Raw, height: number): Float32Array {
  const count = leaves.position.length / 3;
  const colors = new Float32Array(count * 3);
  let reach = 0.1;
  for (let v = 0; v < count; v += 1) reach = Math.max(reach, Math.hypot(leaves.position[v * 3] ?? 0, leaves.position[v * 3 + 2] ?? 0));
  const middle = height * 0.55;
  for (let v = 0; v < count; v += 1) {
    const x = leaves.position[v * 3] ?? 0;
    const y = leaves.position[v * 3 + 1] ?? 0;
    const z = leaves.position[v * 3 + 2] ?? 0;
    let ox = x;
    let oy = y - middle;
    let oz = z;
    const len = Math.hypot(ox, oy, oz) || 1;
    ox /= len;
    oy = oy / len + 0.25;
    oz /= len;
    const nx = 0.7 * ox + 0.3 * (leaves.normal[v * 3] ?? 0);
    const ny = 0.7 * oy + 0.3 * (leaves.normal[v * 3 + 1] ?? 0);
    const nz = 0.7 * oz + 0.3 * (leaves.normal[v * 3 + 2] ?? 0);
    const nl = Math.hypot(nx, ny, nz) || 1;
    leaves.normal[v * 3] = nx / nl;
    leaves.normal[v * 3 + 1] = ny / nl;
    leaves.normal[v * 3 + 2] = nz / nl;
    const up = Math.min(1, Math.max(0, y / height));
    const out = Math.min(1, Math.hypot(x, z) / reach);
    const shade = (0.55 + 0.45 * Math.pow(up, 0.75)) * (0.8 + 0.3 * out);
    colors[v * 3] = shade;
    colors[v * 3 + 1] = shade;
    colors[v * 3 + 2] = shade;
  }
  return colors;
}

const barkSource = join(source, 'textures', 'Bark_baseColor.jpeg');
const leafSource = join(source, 'textures', 'Leaves_baseColor.png');
const leafNormalSource = join(source, 'textures', 'Leaves_normal.png');
for (const required of [join(source, 'scene.gltf'), join(source, 'scene.bin'), join(source, 'license.txt'), barkSource, leafSource, leafNormalSource]) {
  if (!existsSync(required)) fail(`missing source file ${required}`);
}

const input = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(join(source, 'scene.gltf'));
const findNode = (name: string): Node | undefined => input.getRoot().listNodes().find((node) => node.getName() === name);

const output = new Document();
const buffer = output.createBuffer();
const scene = output.createScene('trees');
const barkMaterial: Material = output
  .createMaterial('Bark')
  .setBaseColorTexture(output.createTexture('bark').setImage(readFileSync(barkSource)).setMimeType('image/jpeg'))
  .setMetallicFactor(0)
  .setRoughnessFactor(0.9)
  .setDoubleSided(true);
const leafMaterial: Material = output
  .createMaterial('Leaves')
  .setBaseColorTexture(output.createTexture('leaves').setImage(readFileSync(leafSource)).setMimeType('image/png'))
  .setNormalTexture(output.createTexture('leaves-normal').setImage(readFileSync(leafNormalSource)).setMimeType('image/png'))
  .setAlphaMode('MASK')
  .setAlphaCutoff(0.5)
  .setMetallicFactor(0)
  .setRoughnessFactor(0.55)
  .setDoubleSided(true);

function addMesh(name: string, raw: Raw, material: Material, colors?: Float32Array): void {
  const primitive = output
    .createPrimitive()
    .setAttribute('POSITION', output.createAccessor().setType('VEC3').setArray(raw.position).setBuffer(buffer))
    .setAttribute('NORMAL', output.createAccessor().setType('VEC3').setArray(raw.normal).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', output.createAccessor().setType('VEC2').setArray(raw.uv).setBuffer(buffer))
    .setIndices(output.createAccessor().setType('SCALAR').setArray(raw.index).setBuffer(buffer))
    .setMaterial(material);
  if (colors !== undefined) primitive.setAttribute('COLOR_0', output.createAccessor().setType('VEC3').setArray(colors).setBuffer(buffer));
  const mesh = output.createMesh(name).addPrimitive(primitive);
  scene.addChild(output.createNode(name).setMesh(mesh));
}

const summary: string[] = [];
TREES.forEach(([barkName, leafName], variant) => {
  const barkNode = findNode(barkName);
  const leafNode = findNode(leafName);
  if (barkNode === undefined || leafNode === undefined) fail(`tree ${variant}: node ${barkName} or ${leafName} not found`);
  const placed = liftCrown(recentre(readNode(barkNode), readNode(leafNode)));
  const rootDistance = Math.hypot(
    placed.leaves.position.reduce((s, v, i) => (i % 3 === 0 ? s + v : s), 0) / (placed.leaves.position.length / 3),
    placed.leaves.position.reduce((s, v, i) => (i % 3 === 2 ? s + v : s), 0) / (placed.leaves.position.length / 3),
  );
  if (rootDistance > 3) fail(`tree ${variant}: leaves are ${rootDistance.toFixed(1)} m from the trunk, wrong pairing`);
  const leafPieces = new Set(components(placed.leaves)).size;
  LEVELS.forEach((level, lod) => {
    const leaves = thinLeaves(placed.leaves, level.leaves);
    const cut = placed.height * level.trunk;
    const bark = level.trunk >= 1 ? placed.bark : subset(placed.bark, (a, b, c) => Math.max(placed.bark.position[a * 3 + 1] ?? 0, placed.bark.position[b * 3 + 1] ?? 0, placed.bark.position[c * 3 + 1] ?? 0) <= cut);
    const lodLeaves: Raw = { position: Float32Array.from(leaves.position), normal: Float32Array.from(leaves.normal), uv: leaves.uv, index: leaves.index };
    const colors = shadeLeaves(lodLeaves, placed.height);
    addMesh(`v${variant}_lod${lod}_bark`, bark, barkMaterial);
    addMesh(`v${variant}_lod${lod}_leaves`, lodLeaves, leafMaterial, colors);
    summary.push(`tree ${variant} lod ${lod}: ${(bark.index.length + lodLeaves.index.length) / 3} triangles${lod === 0 ? `, ${placed.height.toFixed(1)} m high, ${leafPieces} leaf pieces` : ''}`);
  });
});

STUMPS.forEach(([radius, height], n) => addMesh(`stump${n}`, makeStump(radius, height, 10), barkMaterial));

mkdirSync(target, { recursive: true });
await new NodeIO().write(join(target, 'trees.glb'), output);
// The compressed copy made by `pnpm assets:prepare` is of the old trees now; the client falls back to trees.glb until prepare runs again.
rmSync(join(target, 'trees.ktx2.glb'), { force: true });
copyFileSync(join(source, 'license.txt'), join(target, 'license.txt'));
writeFileSync(join(target, 'trees.json'), `${JSON.stringify({ variants: TREES.length, levels: LEVELS.length }, null, 2)}\n`);
console.log(summary.join('\n'));
console.log(`Wrote ${join(target, 'trees.glb')}`);
