import { Document } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { buildCollisionFile } from '../src/build.js';
import { thinTrees } from '../src/thin-trees.js';
import type { TreeThinningConfig } from '../src/thin-trees.js';

const config: TreeThinningConfig = {
  removeShare: 0.5,
  seed: 7,
  kinds: [{ trunk: 'Bark', leaves: 'Leaves' }],
  minTrunkVertices: 3,
  leafReachMeters: 14,
};

/** One mesh node holding a separate small piece (a tetrahedron) at each spot, all with one material. */
function addPieces(document: Document, name: string, material: string, spots: readonly (readonly [number, number, number])[]): void {
  const buffer = document.getRoot().listBuffers()[0] ?? document.createBuffer('main');
  const positions: number[] = [];
  const indices: number[] = [];
  spots.forEach(([x, y, z], i) => {
    positions.push(x - 0.3, y, z - 0.3, x + 0.3, y, z - 0.3, x, y, z + 0.3, x, y + 4, z);
    const b = i * 4;
    indices.push(b, b + 1, b + 2, b, b + 1, b + 3, b + 1, b + 2, b + 3, b + 2, b, b + 3);
  });
  const primitive = document
    .createPrimitive()
    .setAttribute('POSITION', document.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buffer))
    .setIndices(document.createAccessor().setType('SCALAR').setArray(new Uint32Array(indices)).setBuffer(buffer))
    .setMaterial(document.createMaterial(material));
  const node = document.createNode(name).setMesh(document.createMesh(name).addPrimitive(primitive));
  const scene = document.getRoot().listScenes()[0] ?? document.createScene('scene');
  scene.addChild(node);
}

/** A row of 20 trees, 6 m apart, each with a leaf card 1 m above its trunk top, plus ground. */
function forest(): Document {
  const document = new Document();
  const trees = Array.from({ length: 20 }, (_, i) => [i * 6, 0, 0] as const);
  addPieces(document, 'Ground', 'Ground', [[0, -1, 0]]);
  addPieces(document, 'Trunks', 'Bark', trees);
  addPieces(document, 'Crowns', 'Leaves', trees.map(([x, , z]) => [x, 5, z] as const));
  return document;
}

const triangles = (document: Document, node: string): number =>
  (document.getRoot().listNodes().find((n) => n.getName() === node)?.getMesh()?.listPrimitives()[0]?.getIndices()?.getCount() ?? 0) / 3;
const vertices = (document: Document, node: string): number =>
  document.getRoot().listNodes().find((n) => n.getName() === node)?.getMesh()?.listPrimitives()[0]?.getAttribute('POSITION')?.getCount() ?? 0;
const trunkXs = (document: Document): number[] => {
  const array = document.getRoot().listNodes().find((n) => n.getName() === 'Trunks')?.getMesh()?.listPrimitives()[0]?.getAttribute('POSITION')?.getArray();
  const xs: number[] = [];
  for (let i = 0; array !== null && array !== undefined && i < array.length; i += 12) xs.push(Math.round((array[i] ?? 0) + 0.3));
  return xs;
};

describe('thinTrees', () => {
  it('removes the asked share of trees with their leaf cards, and leaves other meshes alone', () => {
    const document = forest();
    const report = thinTrees(document, config);
    expect(report).toEqual({ treesBefore: 20, treesRemoved: 10, leafCardsRemoved: 10, trianglesRemoved: 80 });
    expect(triangles(document, 'Trunks')).toBe(40);
    expect(triangles(document, 'Crowns')).toBe(40);
    expect(vertices(document, 'Trunks')).toBe(40);
    expect(vertices(document, 'Crowns')).toBe(40);
    expect(triangles(document, 'Ground')).toBe(4);
  });

  it('keeps each leaf card with its own trunk', () => {
    const document = forest();
    thinTrees(document, config);
    const crowns = document.getRoot().listNodes().find((n) => n.getName() === 'Crowns')?.getMesh()?.listPrimitives()[0]?.getAttribute('POSITION')?.getArray();
    const crownXs: number[] = [];
    for (let i = 0; crowns !== null && crowns !== undefined && i < crowns.length; i += 12) crownXs.push(Math.round((crowns[i] ?? 0) + 0.3));
    expect(crownXs).toEqual(trunkXs(document));
  });

  it('spreads the kept trees: in an even row, no gap is wider than two tree spacings', () => {
    const document = forest();
    thinTrees(document, config);
    const xs = trunkXs(document).sort((a, b) => a - b);
    expect(xs).toHaveLength(10);
    for (let i = 1; i < xs.length; i += 1) expect((xs[i] ?? 0) - (xs[i - 1] ?? 0)).toBeLessThanOrEqual(12);
  });

  it('thins a dense clump before trees standing on open ground', () => {
    const document = new Document();
    const clump = Array.from({ length: 5 }, (_, i) => [100 + i * 0.8, 0, 0] as const);
    const open = Array.from({ length: 15 }, (_, i) => [i * 10, 0, 40] as const);
    addPieces(document, 'Trunks', 'Bark', [...clump, ...open]);
    const report = thinTrees(document, { ...config, removeShare: 0.2 });
    expect(report.treesRemoved).toBe(4);
    const xs = trunkXs(document);
    // The open row is untouched and one tree of the clump stays.
    expect(xs.filter((x) => x >= 99 && x <= 104)).toHaveLength(1);
    expect(xs).toHaveLength(16);
  });
  it('gives the same trees for the same seed', () => {
    const a = forest();
    const b = forest();
    thinTrees(a, config);
    thinTrees(b, config);
    expect(trunkXs(a)).toEqual(trunkXs(b));
  });

  it('removes nothing at share 0 and everything at share 1', () => {
    const none = forest();
    expect(thinTrees(none, { ...config, removeShare: 0 }).treesRemoved).toBe(0);
    expect(triangles(none, 'Trunks')).toBe(80);
    const all = forest();
    expect(thinTrees(all, { ...config, removeShare: 1 }).treesRemoved).toBe(20);
    expect(triangles(all, 'Trunks')).toBe(0);
    expect(triangles(all, 'Crowns')).toBe(0);
  });

  it('the collision file built after thinning no longer has the removed trunks', () => {
    const document = forest();
    thinTrees(document, config);
    const built = buildCollisionFile(
      { document, sourceName: 'test.gltf', sourceSha256: '0'.repeat(64), binaryName: 'test.bin' },
      { include: ['Ground', 'Trunks'], maxTriangles: 1000 },
    );
    expect(built.ok).toBe(true);
    if (built.ok) expect(built.value.manifest.triangleCount).toBe(4 + 40);
  });
});