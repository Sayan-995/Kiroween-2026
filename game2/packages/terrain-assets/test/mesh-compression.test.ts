import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { describe, expect, it } from 'vitest';
import { checkCompressedMeshes, compressMeshes, countMeshes, dropEmptyPrimitives, meshoptModelName } from '../src/mesh-compression.js';
import { createMeshoptCodec } from '../src/meshopt-codec.js';

const codec = createMeshoptCodec();

async function meshIo(): Promise<NodeIO> {
  await codec.ready();
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': codec.encoder, 'meshopt.decoder': codec.decoder });
}

/** A bumpy 24 x 24 grid, 100 m wide, with normals and texture coordinates, plus a node whose mesh has no vertices. */
function scene(): Document {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const n = 24;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  for (let z = 0; z <= n; z += 1) {
    for (let x = 0; x <= n; x += 1) {
      positions.push(-50 + (100 * x) / n, Math.sin(x * 0.7) * Math.cos(z * 0.4) * 3.3, -50 + (100 * z) / n);
      const nx = Math.sin(x * 0.3) * 0.2;
      const nz = Math.cos(z * 0.5) * 0.2;
      const length = Math.hypot(nx, 1, nz);
      normals.push(nx / length, 1 / length, nz / length);
      uvs.push(x / n, z / n);
    }
  }
  const indices: number[] = [];
  for (let z = 0; z < n; z += 1) {
    for (let x = 0; x < n; x += 1) {
      const a = z * (n + 1) + x;
      indices.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  }
  const ground = doc.createMaterial('Ground');
  const primitive = doc
    .createPrimitive()
    .setMaterial(ground)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(indices)).setBuffer(buffer))
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(positions)).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(normals)).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uvs)).setBuffer(buffer));
  const empty = doc
    .createPrimitive()
    .setMaterial(doc.createMaterial('Leaves'))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(0)).setBuffer(buffer))
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(0)).setBuffer(buffer));
  const sceneNode = doc.createScene('scene');
  sceneNode.addChild(doc.createNode('Terrain_1').setMesh(doc.createMesh('ground').addPrimitive(primitive)));
  sceneNode.addChild(doc.createNode('Leaves_2').setMesh(doc.createMesh('leaves').addPrimitive(empty)));
  return doc;
}

describe('compressMeshes', () => {
  it('writes a smaller EXT_meshopt_compression file that reads back with the same counts, exact positions and quantized normals', async () => {
    const io = await meshIo();
    const plainBytes = await io.writeBinary(scene());
    const document = scene();
    expect(await compressMeshes(document, codec, { keepOrder: false, quantize: true })).toEqual({ emptyRemoved: 1, quantized: true });
    const compressedBytes = await io.writeBinary(document);
    expect(compressedBytes.byteLength).toBeLessThan(plainBytes.byteLength * 0.6);

    const back = await io.readBinary(compressedBytes);
    const used = back.getRoot().listExtensionsUsed().map((extension) => extension.extensionName);
    expect(used).toContain('EXT_meshopt_compression');
    expect(used).toContain('KHR_mesh_quantization');
    const prim = back.getRoot().listMeshes()[0]?.listPrimitives()[0];
    expect(prim?.getAttribute('POSITION')?.getComponentType()).toBe(5126);
    expect(prim?.getAttribute('NORMAL')?.getComponentType()).not.toBe(5126);
    // Node names stay, and the node of the empty mesh is still there.
    expect(back.getRoot().listNodes().map((node) => node.getName())).toEqual(['Terrain_1', 'Leaves_2']);

    const source = scene();
    dropEmptyPrimitives(source);
    expect(checkCompressedMeshes(source, back, { keepOrder: false, quantize: true })).toEqual([]);
    expect(countMeshes(back)).toMatchObject({ meshes: 1, primitives: 1, triangles: 24 * 24 * 2 });
  });

  it('keeps the vertex order when asked, exact without quantizing, and the check catches a moved vertex', async () => {
    const io = await meshIo();
    const source = scene();
    dropEmptyPrimitives(source);
    for (const quantize of [false, true]) {
      const document = scene();
      await compressMeshes(document, codec, { keepOrder: true, quantize });
      const back = await io.readBinary(await io.writeBinary(document));
      expect(checkCompressedMeshes(source, back, { keepOrder: true, quantize })).toEqual([]);
      const used = back.getRoot().listExtensionsUsed().map((extension) => extension.extensionName);
      expect(used.includes('KHR_mesh_quantization')).toBe(quantize);
    }

    const exact = scene();
    await compressMeshes(exact, codec, { keepOrder: true, quantize: false });
    const back = await io.readBinary(await io.writeBinary(exact));
    back.getRoot().listMeshes()[0]?.listPrimitives()[0]?.getAttribute('POSITION')?.setElement(5, [0, 99, 0]);
    expect(checkCompressedMeshes(source, back, { keepOrder: true, quantize: false }).map((problem) => problem.message)).toContain('primitive 0 POSITION: values differ');
    expect(checkCompressedMeshes(source, back, { keepOrder: false, quantize: true }).length).toBeGreaterThan(0);
  });

  it('does not quantize when keeping the order would let gltf-transform renumber a mostly unused primitive', async () => {
    const document = scene();
    const prim = document.getRoot().listMeshes()[0]?.listPrimitives()[0];
    prim?.getIndices()?.setArray(new Uint32Array([0, 25, 1]));
    expect(await compressMeshes(document, codec, { keepOrder: true, quantize: true })).toEqual({ emptyRemoved: 1, quantized: false });
  });
});

describe('countMeshes and names', () => {
  it('lists materials shared by more than one primitive and names the meshopt copy', () => {
    const doc = scene();
    const ground = doc.getRoot().listMaterials()[0];
    const extra = doc.getRoot().listMeshes()[1]?.listPrimitives()[0];
    if (ground !== undefined) extra?.setMaterial(ground);
    expect(countMeshes(doc).sharedMaterials).toEqual({ Ground: 2 });
    expect(meshoptModelName('scene.ktx2.gltf')).toBe('scene.ktx2.meshopt.gltf');
    expect(meshoptModelName('trees.glb')).toBe('trees.meshopt.glb');
  });
});
