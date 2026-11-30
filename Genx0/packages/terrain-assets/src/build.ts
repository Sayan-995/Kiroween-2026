import { err, ok } from '@game2/contracts';
import type { Result } from '@game2/contracts';
import type { Document, Node as GltfNode } from '@gltf-transform/core';
import { z } from 'zod';
import { COLLISION_FORMAT_VERSION, encodeCollisionBinary, encodeManifest, sha256Hex } from './collision-file.js';
import type { CollisionManifest } from './collision-file.js';
import { buildDepthMap, carveWaterBed, waterBedSchema } from './water-bed.js';
import type { GroundMesh, RgbaImage, WaterBedConfig } from './water-bed.js';

export type { CollisionManifest } from './collision-file.js';
export type { RgbaImage, WaterBedConfig } from './water-bed.js';

export interface CollisionSetConfig {
  /** Names of node groups whose meshes block movement. A mesh counts when its node or any ancestor has one of these names. */
  readonly include: readonly string[];
  readonly maxTriangles: number;
  /** Lowers the ground under the painted water into a bed, so players wade in it instead of walking on it. */
  readonly water?: WaterBedConfig | undefined;
}

export const collisionSetSchema = z.strictObject({
  include: z.array(z.string().min(1)).min(1),
  maxTriangles: z.number().int().min(1),
  water: waterBedSchema.optional(),
});

export interface BuildInput {
  readonly document: Document;
  readonly sourceName: string;
  readonly sourceSha256: string;
  readonly binaryName: string;
  /** The ground colour picture that shows where the water is. Needed when the config has `water`. */
  readonly waterImage?: RgbaImage | undefined;
}

export interface WaterBedReport {
  /** Square metres of painted water with a bed under it. */
  readonly area: number;
  readonly trianglesAdded: number;
  readonly maxDepth: number;
}

export interface BuildOutput {
  readonly manifest: CollisionManifest;
  readonly manifestText: string;
  readonly binary: Uint8Array;
  /** Present when the config has `water`. */
  readonly water?: WaterBedReport | undefined;
}

export interface PrepareError {
  readonly code: 'MISSING_NODE' | 'NO_TRIANGLES' | 'TOO_MANY_TRIANGLES' | 'UNSUPPORTED_PRIMITIVE' | 'BAD_GEOMETRY' | 'MISSING_WATER_TEXTURE';
  readonly message: string;
}

const TRIANGLES_MODE = 4;

function transformPoint(m: ArrayLike<number>, x: number, y: number, z: number, out: number[]): void {
  out[0] = (m[0] ?? 0) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z + (m[12] ?? 0);
  out[1] = (m[1] ?? 0) * x + (m[5] ?? 0) * y + (m[9] ?? 0) * z + (m[13] ?? 0);
  out[2] = (m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 0) * z + (m[14] ?? 0);
}

/** One primitive in world space, with indices local to it. `uvs` is set for the ground that carries the painted water. */
interface Chunk {
  positions: number[];
  indices: number[];
  readonly uvs: number[] | undefined;
}

/**
 * Selects the meshes under the included node names, bakes their world matrices into the vertex positions
 * and concatenates them into one triangle soup. Output is deterministic: nodes are visited in document order.
 * With `water` in the config, the ground under the painted water is lowered into a bed first (see `water-bed.ts`).
 */
export function buildCollisionFile(input: BuildInput, config: CollisionSetConfig): Result<BuildOutput, PrepareError> {
  const include = new Set(config.include);
  const found = new Set<string>();
  const chunks: Chunk[] = [];
  let failure: PrepareError | undefined;
  const waterConfig = config.water;
  if (waterConfig !== undefined && input.waterImage === undefined) {
    return err({ code: 'MISSING_WATER_TEXTURE', message: `The collision set has water, but the picture ${waterConfig.texture} was not given` });
  }
  let waterNodeFound = waterConfig === undefined;

  const point: number[] = [0, 0, 0];
  const element: number[] = [0, 0, 0];

  const collect = (node: GltfNode, underWater: boolean): void => {
    const mesh = node.getMesh();
    if (mesh === null) return;
    const world = node.getWorldMatrix();
    for (const primitive of mesh.listPrimitives()) {
      if (primitive.getMode() !== TRIANGLES_MODE) {
        failure ??= { code: 'UNSUPPORTED_PRIMITIVE', message: `Node ${node.getName()} has a primitive that is not a triangle list` };
        return;
      }
      const positionAccessor = primitive.getAttribute('POSITION');
      if (positionAccessor === null) {
        failure ??= { code: 'BAD_GEOMETRY', message: `Node ${node.getName()} has a primitive without POSITION` };
        return;
      }
      const count = positionAccessor.getCount();
      const positions: number[] = new Array<number>(count * 3);
      for (let i = 0; i < count; i += 1) {
        positionAccessor.getElement(i, element);
        transformPoint(world, element[0] ?? 0, element[1] ?? 0, element[2] ?? 0, point);
        positions[i * 3] = Math.fround(point[0] ?? 0);
        positions[i * 3 + 1] = Math.fround(point[1] ?? 0);
        positions[i * 3 + 2] = Math.fround(point[2] ?? 0);
      }
      const indexAccessor = primitive.getIndices();
      let indices: number[];
      if (indexAccessor === null) {
        indices = Array.from({ length: count }, (_, i) => i);
      } else {
        const raw = indexAccessor.getArray();
        indices = new Array<number>(raw?.length ?? 0);
        for (let i = 0; i < indices.length; i += 1) indices[i] = raw?.[i] ?? 0;
      }
      if (indices.length % 3 !== 0) {
        failure ??= { code: 'BAD_GEOMETRY', message: `Node ${node.getName()} has an index count that is not a multiple of 3` };
        return;
      }
      let uvs: number[] | undefined;
      const uvAccessor = underWater ? primitive.getAttribute('TEXCOORD_0') : null;
      if (uvAccessor !== null) {
        uvs = new Array<number>(count * 2);
        for (let i = 0; i < count; i += 1) {
          uvAccessor.getElement(i, element);
          uvs[i * 2] = element[0] ?? 0;
          uvs[i * 2 + 1] = element[1] ?? 0;
        }
      }
      chunks.push({ positions, indices, uvs });
    }
  };

  const visit = (node: GltfNode, included: boolean, underWater: boolean): void => {
    const name = node.getName();
    if (include.has(name)) found.add(name);
    const isIncluded = included || include.has(name);
    const isWater = underWater || (waterConfig !== undefined && name === waterConfig.node);
    if (isWater) waterNodeFound = true;
    if (isIncluded) collect(node, isWater);
    for (const child of node.listChildren()) visit(child, isIncluded, isWater);
  };

  for (const scene of input.document.getRoot().listScenes()) {
    for (const child of scene.listChildren()) visit(child, false, false);
  }

  const missing = config.include.filter((name) => !found.has(name));
  if (missing.length > 0) {
    return err({ code: 'MISSING_NODE', message: `Collision set names not found in ${input.sourceName}: ${missing.join(', ')}` });
  }
  if (!waterNodeFound) return err({ code: 'MISSING_NODE', message: `The water node ${waterConfig?.node ?? ''} is not in ${input.sourceName}` });
  if (failure !== undefined) return err(failure);

  // The bed under the painted water. The map of the water is made from every ground chunk first, so shores that run
  // across two chunks are measured the same on both sides.
  let water: WaterBedReport | undefined;
  if (waterConfig !== undefined && input.waterImage !== undefined) {
    const ground = chunks.filter((chunk) => chunk.uvs !== undefined);
    const meshes: GroundMesh[] = ground.map((chunk) => ({ positions: chunk.positions, uvs: chunk.uvs ?? [], indices: chunk.indices }));
    const depths = buildDepthMap(meshes, input.waterImage, waterConfig);
    let trianglesAdded = 0;
    for (const chunk of ground) {
      const carved = carveWaterBed({ positions: chunk.positions, uvs: chunk.uvs ?? [], indices: chunk.indices }, depths, waterConfig);
      chunk.positions = carved.positions;
      chunk.indices = carved.indices;
      trianglesAdded += carved.trianglesAdded;
    }
    water = { area: depths.waterArea, trianglesAdded, maxDepth: waterConfig.maxDepth };
  }

  let vertexCount = 0;
  let triangleCount = 0;
  for (const chunk of chunks) {
    vertexCount += chunk.positions.length / 3;
    triangleCount += chunk.indices.length / 3;
  }
  if (triangleCount === 0) return err({ code: 'NO_TRIANGLES', message: 'The collision set contains no triangles' });
  if (triangleCount > config.maxTriangles) {
    return err({ code: 'TOO_MANY_TRIANGLES', message: `The collision set has ${triangleCount} triangles, the limit is ${config.maxTriangles}` });
  }

  const positions = new Float32Array(vertexCount * 3);
  const indices = new Uint32Array(triangleCount * 3);
  let vertexOffset = 0;
  let indexOffset = 0;
  for (const chunk of chunks) {
    positions.set(chunk.positions, vertexOffset * 3);
    for (let i = 0; i < chunk.indices.length; i += 1) indices[indexOffset + i] = (chunk.indices[i] ?? 0) + vertexOffset;
    vertexOffset += chunk.positions.length / 3;
    indexOffset += chunk.indices.length;
  }

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      return err({ code: 'BAD_GEOMETRY', message: 'The collision set contains a non-finite vertex position' });
    }
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }

  const binary = encodeCollisionBinary(positions, indices);
  const manifest: CollisionManifest = {
    formatVersion: COLLISION_FORMAT_VERSION,
    source: { name: input.sourceName, sha256: input.sourceSha256 },
    nodes: [...config.include],
    vertexCount,
    triangleCount,
    bounds: { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } },
    binary: { name: input.binaryName, byteLength: binary.byteLength, sha256: sha256Hex(binary) },
  };
  return ok({ manifest, manifestText: encodeManifest(manifest), binary, water });
}

export { thinTrees, treeThinningSchema } from './thin-trees.js';
export type { TreeKindConfig, TreeThinningConfig, TreeThinningReport } from './thin-trees.js';
