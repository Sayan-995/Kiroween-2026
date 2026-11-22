// Compresses the vertex and index data of a glTF document with EXT_meshopt_compression, and checks a compressed copy against its source.
// The meshopt encoder and decoder are behind `MeshCodec`, so nothing here depends on a concrete library.
import { PropertyType } from '@gltf-transform/core';
import type { Accessor, Document, Primitive } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { prune, quantize, reorder } from '@gltf-transform/functions';

/** The meshopt library as gltf-transform uses it. The shipped adapter is `meshopt-codec.ts`. */
export interface MeshCodec {
  /** Resolves when `encoder` and `decoder` can be used. */
  ready(): Promise<void>;
  /** Given to gltf-transform's `reorder` and to its writer as the `meshopt.encoder` dependency. */
  readonly encoder: unknown;
  /** Given to gltf-transform's reader as the `meshopt.decoder` dependency. */
  readonly decoder: unknown;
}

/**
 * Bits kept per vertex attribute. Positions are never quantized: the client uses the tree geometry without its node transform
 * (instanced meshes), and it bakes and measures the terrain geometry, so positions keep their exact 32-bit values.
 */
export interface MeshQuantization {
  readonly normal: number;
  readonly texcoord: number;
  readonly color: number;
  readonly weight: number;
}

/** Normals and tangents to 10 bits (0.1 degree), texture coordinates to 12 bits (1/4096 of the texture), colours and skin weights to 8 bits. */
export const DEFAULT_MESH_QUANTIZATION: MeshQuantization = { normal: 10, texcoord: 12, color: 8, weight: 8 };

const NOT_POSITION = /^(?!POSITION$)/;

export interface CompressMeshOptions {
  /**
   * Keep the vertex and triangle order as it is. For models whose vertex order the client depends on: the terrain, whose trunk
   * pieces the client numbers in vertex order to choose and place the trees. Otherwise the order is optimised for a small download.
   */
  readonly keepOrder: boolean;
  /** Quantize the vertex attributes other than `POSITION` (see `MeshQuantization`). Without it every vertex value stays exact. */
  readonly quantize: boolean;
  readonly bits?: MeshQuantization;
}

export interface CompressMeshResult {
  /** Primitives without vertices that were removed. */
  readonly emptyRemoved: number;
  /**
   * False when quantizing was asked for but skipped: with `keepOrder`, gltf-transform would compact (and so renumber) a primitive
   * that uses fewer than half of its vertices, so such a document keeps exact values.
   */
  readonly quantized: boolean;
}

/** True when gltf-transform's `quantize` would compact the primitive (it does when fewer than half of the vertices are used). */
function wouldCompact(primitive: Primitive): boolean {
  const indices = primitive.getIndices();
  const count = primitive.getAttribute('POSITION')?.getCount() ?? 0;
  if (indices === null) return false;
  const used = new Set<number>();
  for (let i = 0; i < indices.getCount(); i += 1) used.add(indices.getScalar(i));
  return used.size < count / 2;
}

/**
 * Removes primitives without vertices (the meshopt writer cannot store an empty buffer), and meshes left without primitives.
 * Nodes keep their names and places. Returns how many primitives were removed.
 */
export function dropEmptyPrimitives(document: Document): number {
  let removed = 0;
  for (const mesh of document.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      if ((primitive.getAttribute('POSITION')?.getCount() ?? 0) > 0) continue;
      const accessors = [...primitive.listAttributes(), primitive.getIndices()];
      mesh.removePrimitive(primitive);
      primitive.dispose();
      // Its accessors would still be written (and compressed) if nothing else used them.
      for (const accessor of accessors) {
        if (accessor !== null && accessor.listParents().every((parent) => parent.propertyType === PropertyType.ROOT)) accessor.dispose();
      }
      removed += 1;
    }
    if (mesh.listPrimitives().length === 0) mesh.dispose();
  }
  return removed;
}

/**
 * Marks the document so that the writer stores its vertex, index and animation buffers with EXT_meshopt_compression (a required
 * extension). Before that, unless `keepOrder`, every indexed primitive is reordered for a small download, and with `quantize`
 * all vertex attributes except `POSITION` are quantized. Positions are never changed. Node names, materials, skins and
 * animations are left as they are, and no meshes are merged. Empty primitives are removed (see `dropEmptyPrimitives`).
 * The document is changed in place.
 */
export async function compressMeshes(document: Document, codec: MeshCodec, options: CompressMeshOptions): Promise<CompressMeshResult> {
  const bits = options.bits ?? DEFAULT_MESH_QUANTIZATION;
  await codec.ready();
  const emptyRemoved = dropEmptyPrimitives(document);
  if (!options.keepOrder) await document.transform(reorder({ encoder: codec.encoder, target: 'size' }));
  const quantized = options.quantize && !(options.keepOrder && listPrimitives(document).some(wouldCompact));
  if (quantized) {
    await document.transform(
      quantize({ pattern: NOT_POSITION, quantizeNormal: bits.normal, quantizeTexcoord: bits.texcoord, quantizeColor: bits.color, quantizeWeight: bits.weight, cleanup: false }),
      // Only the accessors that quantizing replaced are dropped; nodes, materials and skins stay even when unused.
      prune({ propertyTypes: [PropertyType.ACCESSOR], keepAttributes: true, keepIndices: true, keepLeaves: true, keepSolidTextures: true }),
    );
    // Integer normals, tangents and texture coordinates need KHR_mesh_quantization. gltf-transform adds it only when positions are quantized.
    if (listPrimitives(document).some(hasQuantizedAttribute)) document.createExtension(KHRMeshQuantization).setRequired(true);
  }
  document.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  return { emptyRemoved, quantized };
}

function hasQuantizedAttribute(primitive: Primitive): boolean {
  return primitive.listSemantics().some((semantic) => {
    const attribute = primitive.getAttribute(semantic);
    return attribute !== null && !semantic.startsWith('JOINTS_') && attribute.getComponentType() !== 5126;
  });
}

/** Primitives of every mesh, in document order. */
function listPrimitives(document: Document): Primitive[] {
  return document
    .getRoot()
    .listMeshes()
    .flatMap((mesh) => mesh.listPrimitives());
}

export interface MeshCounts {
  readonly meshes: number;
  readonly primitives: number;
  readonly triangles: number;
  /** Vertices of all primitives (shared accessors counted once per primitive). */
  readonly vertices: number;
  /** Materials used by more than one primitive, with their primitive count. Each primitive is one draw call when drawn as it is. */
  readonly sharedMaterials: Readonly<Record<string, number>>;
}

export function countMeshes(document: Document): MeshCounts {
  const perMaterial = new Map<string, number>();
  let triangles = 0;
  let vertices = 0;
  const primitives = listPrimitives(document);
  for (const primitive of primitives) {
    const indices = primitive.getIndices();
    const position = primitive.getAttribute('POSITION');
    const corners = indices?.getCount() ?? position?.getCount() ?? 0;
    if (primitive.getMode() === 4) triangles += Math.floor(corners / 3);
    vertices += position?.getCount() ?? 0;
    const name = primitive.getMaterial()?.getName() ?? '(none)';
    perMaterial.set(name, (perMaterial.get(name) ?? 0) + 1);
  }
  const sharedMaterials: Record<string, number> = {};
  for (const [name, count] of perMaterial) if (count > 1) sharedMaterials[name] = count;
  return { meshes: document.getRoot().listMeshes().length, primitives: primitives.length, triangles, vertices, sharedMaterials };
}

export interface MeshCheckProblem {
  readonly mesh: string;
  readonly message: string;
}

/** Largest error that `bits` of quantization can add to a value in [-1, 1] (signed) or [0, 1], with a margin for rounding. */
const quantizationStep = (bits: number, signed: boolean): number => 1.01 / (Math.pow(2, signed ? bits - 1 : bits) - 1);

function toleranceOf(semantic: string, bits: MeshQuantization): number {
  if (semantic === 'POSITION' || semantic.startsWith('JOINTS_')) return 1e-6;
  if (semantic === 'NORMAL' || semantic === 'TANGENT') return quantizationStep(bits.normal, true);
  if (semantic.startsWith('TEXCOORD_')) return quantizationStep(bits.texcoord, false);
  if (semantic.startsWith('COLOR_')) return quantizationStep(bits.color, false);
  // Skin weights are also normalised to a sum of 1, which can move each weight by a few steps.
  if (semantic.startsWith('WEIGHTS_')) return 4 * quantizationStep(bits.weight, false);
  return quantizationStep(12, true);
}

/** True when both accessors are missing, or hold the same numbers in the same order with the same component type. */
function sameValues(a: Accessor | null, b: Accessor | null): boolean {
  if (a === null || b === null) return a === b;
  const left = a.getArray();
  const right = b.getArray();
  if (left === null || right === null) return left === right;
  if (a.getComponentType() !== b.getComponentType() || a.getNormalized() !== b.getNormalized() || left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) if (left[i] !== right[i]) return false;
  return true;
}

/** True when both accessors are missing, or have the same count and every value read as a real number is within `tolerance`. */
function closeValues(a: Accessor | null, b: Accessor | null, tolerance: number): boolean {
  if (a === null || b === null) return a === b;
  if (a.getCount() !== b.getCount() || a.getElementSize() !== b.getElementSize()) return false;
  const x: number[] = [];
  const y: number[] = [];
  for (let i = 0; i < a.getCount(); i += 1) {
    a.getElement(i, x);
    b.getElement(i, y);
    for (let c = 0; c < x.length; c += 1) if (!(Math.abs((x[c] ?? 0) - (y[c] ?? 0)) <= tolerance)) return false;
  }
  return true;
}

/** The joints of `JOINTS_<set>` that have a weight above half an 8-bit step anywhere in the primitive, sorted. */
function influencingJoints(primitive: Primitive, set: string): number[] {
  const joints = primitive.getAttribute(`JOINTS_${set}`);
  const weights = primitive.getAttribute(`WEIGHTS_${set}`);
  if (joints === null || weights === null) return [];
  const used = new Set<number>();
  const joint: number[] = [];
  const weight: number[] = [];
  for (let i = 0; i < joints.getCount(); i += 1) {
    joints.getElement(i, joint);
    weights.getElement(i, weight);
    joint.forEach((index, c) => {
      if ((weight[c] ?? 0) > 0.5 / 255) used.add(index);
    });
  }
  return [...used].sort((a, b) => a - b);
}

/** The bounds over all components of a measured attribute, as one component. */
function flatten(measured: { min: number[]; max: number[]; cornerSum: number[] }): { min: number[]; max: number[]; cornerSum: number[] } {
  return { min: [Math.min(...measured.min)], max: [Math.max(...measured.max)], cornerSum: [measured.cornerSum.reduce((sum, value) => sum + value, 0)] };
}

/** True when both index lists hold the same triangles in the same order; with `triangles`, a triangle may be rotated (same winding). */
function sameTriangles(a: Accessor | null, b: Accessor | null, triangles: boolean): boolean {
  if (a === null || b === null) return a === b;
  if (a.getCount() !== b.getCount()) return false;
  if (!triangles) {
    for (let i = 0; i < a.getCount(); i += 1) if (a.getScalar(i) !== b.getScalar(i)) return false;
    return true;
  }
  for (let t = 0; t + 2 < a.getCount(); t += 3) {
    const x = [a.getScalar(t), a.getScalar(t + 1), a.getScalar(t + 2)];
    const y = [b.getScalar(t), b.getScalar(t + 1), b.getScalar(t + 2)];
    const rotated = [0, 1, 2].some((r) => x[0] === y[r] && x[1] === y[(r + 1) % 3] && x[2] === y[(r + 2) % 3]);
    if (!rotated) return false;
  }
  return true;
}

/**
 * Bounds of an attribute over the vertices that triangles use (reordering drops unused vertices), read as real numbers
 * (normalised integers are converted), and the sum over all triangle corners.
 */
function measure(accessor: Accessor, indices: Accessor | null): { min: number[]; max: number[]; cornerSum: number[] } {
  const size = accessor.getElementSize();
  const min = new Array<number>(size).fill(Number.POSITIVE_INFINITY);
  const max = new Array<number>(size).fill(Number.NEGATIVE_INFINITY);
  const cornerSum = new Array<number>(size).fill(0);
  const element: number[] = [];
  const corners = indices?.getCount() ?? accessor.getCount();
  for (let i = 0; i < corners; i += 1) {
    accessor.getElement(indices === null ? i : indices.getScalar(i), element);
    for (let c = 0; c < size; c += 1) {
      const value = element[c] ?? 0;
      if (value < (min[c] ?? 0)) min[c] = value;
      if (value > (max[c] ?? 0)) max[c] = value;
      cornerSum[c] = (cornerSum[c] ?? 0) + value;
    }
  }
  return { min, max, cornerSum };
}

/**
 * Compares a compressed document (read back through the decoder) with its source, primitive by primitive: the same meshes,
 * node names, materials and triangle counts, and no more vertices than before. With `keepOrder`, every triangle and vertex
 * is compared in place. Otherwise the bounds of every attribute must stay within the quantization step, and positions exact
 * (bounds and the sum over all triangle corners, which does not depend on the triangle order).
 * Returns the problems found; an empty list means the copy matches.
 */
export function checkCompressedMeshes(source: Document, compressed: Document, options: CompressMeshOptions): MeshCheckProblem[] {
  const bits = options.bits ?? DEFAULT_MESH_QUANTIZATION;
  const problems: MeshCheckProblem[] = [];
  const sourceMeshes = source.getRoot().listMeshes();
  const outMeshes = compressed.getRoot().listMeshes();
  if (sourceMeshes.length !== outMeshes.length) return [{ mesh: '(document)', message: `${outMeshes.length} meshes, the source has ${sourceMeshes.length}` }];
  const sourceNodes = source.getRoot().listNodes().map((node) => node.getName());
  const outNodes = compressed.getRoot().listNodes().map((node) => node.getName());
  if (sourceNodes.join('\n') !== outNodes.join('\n')) problems.push({ mesh: '(document)', message: 'node names or order differ from the source' });
  sourceMeshes.forEach((sourceMesh, m) => {
    const outMesh = outMeshes[m];
    const name = sourceMesh.getName() || `mesh ${m}`;
    if (outMesh === undefined) return;
    const report = (message: string): void => {
      problems.push({ mesh: name, message });
    };
    if (outMesh.getName() !== sourceMesh.getName()) report(`renamed to ${outMesh.getName()}`);
    const sourcePrims = sourceMesh.listPrimitives();
    const outPrims = outMesh.listPrimitives();
    if (sourcePrims.length !== outPrims.length) {
      report(`${outPrims.length} primitives, the source has ${sourcePrims.length}`);
      return;
    }
    sourcePrims.forEach((sourcePrim, p) => {
      const outPrim = outPrims[p];
      if (outPrim === undefined) return;
      if ((outPrim.getMaterial()?.getName() ?? '') !== (sourcePrim.getMaterial()?.getName() ?? '')) report(`primitive ${p}: material differs`);
      const sourceIndices = sourcePrim.getIndices();
      const outIndices = outPrim.getIndices();
      const sourceCorners = sourceIndices?.getCount() ?? sourcePrim.getAttribute('POSITION')?.getCount() ?? 0;
      const outCorners = outIndices?.getCount() ?? outPrim.getAttribute('POSITION')?.getCount() ?? 0;
      if (sourceCorners !== outCorners) report(`primitive ${p}: ${outCorners} index entries, the source has ${sourceCorners}`);
      const semantics = sourcePrim.listSemantics();
      if (semantics.slice().sort().join() !== outPrim.listSemantics().slice().sort().join()) report(`primitive ${p}: attributes differ`);
      if (options.keepOrder) {
        // Every triangle must be in the same place with the same corners and winding (the meshopt index codec may start a
        // triangle at another corner, which draws the same triangle), and every vertex in the same place: positions exact,
        // other values exact or, when quantized, within one quantization step.
        if (!sameTriangles(sourceIndices, outIndices, sourcePrim.getMode() === 4)) report(`primitive ${p}: triangles differ`);
        for (const semantic of semantics) {
          const a = sourcePrim.getAttribute(semantic);
          const b = outPrim.getAttribute(semantic);
          const exact = !options.quantize || semantic === 'POSITION' || semantic.startsWith('JOINTS_');
          if (!(exact ? sameValues(a, b) : closeValues(a, b, toleranceOf(semantic, bits)))) report(`primitive ${p} ${semantic}: values differ`);
        }
        return;
      }
      for (const semantic of semantics) {
        const sourceAttribute = sourcePrim.getAttribute(semantic);
        const outAttribute = outPrim.getAttribute(semantic);
        if (sourceAttribute === null || outAttribute === null) continue;
        if (outAttribute.getCount() > sourceAttribute.getCount()) report(`primitive ${p} ${semantic}: ${outAttribute.getCount()} vertices, the source has ${sourceAttribute.getCount()}`);
        const tolerance = toleranceOf(semantic, bits);
        if (semantic.startsWith('JOINTS_')) {
          // Quantizing sorts each vertex's influences by weight and sets the joint of a zero weight to 0, so only the joints that move vertices are compared.
          const set = semantic.slice('JOINTS_'.length);
          if (influencingJoints(sourcePrim, set).join() !== influencingJoints(outPrim, set).join()) report(`primitive ${p} ${semantic}: other joints move the vertices`);
          continue;
        }
        // Weights are compared over all their components together, for the same reason.
        const skin = semantic.startsWith('WEIGHTS_');
        const before = skin ? flatten(measure(sourceAttribute, sourceIndices)) : measure(sourceAttribute, sourceIndices);
        const after = skin ? flatten(measure(outAttribute, outIndices)) : measure(outAttribute, outIndices);
        for (let c = 0; c < before.min.length; c += 1) {
          const lowGap = Math.abs((before.min[c] ?? 0) - (after.min[c] ?? 0));
          const highGap = Math.abs((before.max[c] ?? 0) - (after.max[c] ?? 0));
          // Positions keep their 32-bit values, so their bounds match exactly; the margin only covers the float32 storage.
          const scale = semantic === 'POSITION' ? Math.max(1, Math.abs(before.min[c] ?? 0), Math.abs(before.max[c] ?? 0)) : 1;
          if (lowGap > tolerance * scale || highGap > tolerance * scale) report(`primitive ${p} ${semantic}[${c}]: bounds moved by ${Math.max(lowGap, highGap)}`);
        }
        if (semantic === 'POSITION') {
          for (let c = 0; c < before.cornerSum.length; c += 1) {
            const gap = Math.abs((before.cornerSum[c] ?? 0) - (after.cornerSum[c] ?? 0));
            if (gap > 1e-6 * Math.max(1, Math.abs(before.cornerSum[c] ?? 0))) report(`primitive ${p} POSITION[${c}]: triangle corners differ (sum moved by ${gap})`);
          }
        }
      }
    });
  });
  return problems;
}

/** The name of the meshopt copy of a model: `scene.ktx2.gltf` becomes `scene.ktx2.meshopt.gltf`, `trees.glb` becomes `trees.meshopt.glb` (the client builds the same name). */
export const meshoptModelName = (model: string): string => model.replace(/\.(gltf|glb)$/i, '.meshopt.$1');
