import { WebIO, type Document, type Node, type Texture } from '@gltf-transform/core';

/** Fixed `asset.generator` of every Arena_GLB. Part of the output format: changing it changes the bytes. */
export const ARENA_GLB_GENERATOR = 'showdown-arena-exporter 1';

/** One original PNG file to embed. Equal `key` values are merged into one texture. */
export interface TextureSpec {
  readonly key: string;
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** Texture slots of one material. Only base colour and an optional normal map exist. */
export interface MaterialTextureSpec {
  readonly assetId: string;
  readonly baseColor: TextureSpec;
  readonly normal?: TextureSpec;
}

export interface NormalizedGlb {
  readonly bytes: Uint8Array;
  readonly document: Document;
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Rewrites raw exporter output into the final bytes: fixed generator, original PNG bytes embedded
 * (no re-encode) with duplicate files merged, textures created in sorted order, and base colour and
 * normal slots only. Materials are found by name, so the result does not depend on traversal order.
 */
export async function normalizeGlb(
  raw: Uint8Array,
  materials: ReadonlyMap<string, MaterialTextureSpec>,
): Promise<NormalizedGlb> {
  const io = new WebIO();
  const document = await io.readBinary(raw);
  const root = document.getRoot();
  root.getAsset().generator = ARENA_GLB_GENERATOR;

  const unique = new Map<string, TextureSpec>();
  for (const spec of materials.values()) {
    unique.set(spec.baseColor.key, spec.baseColor);
    if (spec.normal !== undefined) unique.set(spec.normal.key, spec.normal);
  }
  const textures = new Map<string, Texture>();
  const ordered = [...unique.values()].sort((a, b) => cmp(a.name, b.name) || cmp(a.key, b.key));
  for (const spec of ordered) {
    textures.set(
      spec.key,
      document.createTexture(spec.name).setImage(spec.bytes).setMimeType('image/png'),
    );
  }

  for (const material of root.listMaterials()) {
    const spec = materials.get(material.getName());
    if (spec === undefined) continue;
    material.setBaseColorTexture(textures.get(spec.baseColor.key) ?? null);
    if (spec.normal !== undefined) material.setNormalTexture(textures.get(spec.normal.key) ?? null);
  }

  return { bytes: await io.writeBinary(document), document };
}

export interface GlbCounts {
  readonly nodes: number;
  /** Nodes that carry a mesh: one per drawn instance, like the meshes of a loaded scene. */
  readonly meshes: number;
  readonly materials: number;
}

export function countGlb(document: Document): GlbCounts {
  const root = document.getRoot();
  const nodes = root.listNodes();
  return {
    nodes: nodes.length,
    meshes: nodes.filter((n) => n.getMesh() !== null).length,
    materials: root.listMaterials().length,
  };
}

export interface Contributor {
  readonly assetId: string;
  readonly bytes: number;
}

function assetOfNode(node: Node, assetOfPlacement: ReadonlyMap<string, string>): string | undefined {
  let current: Node | null = node;
  while (current !== null) {
    const id = (current.getExtras() as Record<string, unknown>)['placementId'];
    if (typeof id === 'string') return assetOfPlacement.get(id);
    current = current.getParentNode();
  }
  return undefined;
}

/**
 * Byte size per asset id: vertex and index data of the meshes of its Placements (each accessor once)
 * plus the embedded images its materials use (each image once, under the smallest asset id using it).
 * Highest first, ties by ascending asset id.
 */
export function measureContributors(
  document: Document,
  assetOfPlacement: ReadonlyMap<string, string>,
  materials: ReadonlyMap<string, MaterialTextureSpec>,
): readonly Contributor[] {
  const bytesByAsset = new Map<string, number>();
  const add = (assetId: string, n: number): void => {
    bytesByAsset.set(assetId, (bytesByAsset.get(assetId) ?? 0) + n);
  };

  const seenAccessors = new Set<unknown>();
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (mesh === null) continue;
    const assetId = assetOfNode(node, assetOfPlacement);
    if (assetId === undefined) continue;
    for (const primitive of mesh.listPrimitives()) {
      const accessors = [primitive.getIndices(), ...primitive.listAttributes()];
      for (const accessor of accessors) {
        if (accessor === null || seenAccessors.has(accessor)) continue;
        seenAccessors.add(accessor);
        add(assetId, accessor.getArray()?.byteLength ?? 0);
      }
    }
  }

  const owner = new Map<Texture, string>();
  for (const material of document.getRoot().listMaterials()) {
    const spec = materials.get(material.getName());
    if (spec === undefined) continue;
    for (const texture of [material.getBaseColorTexture(), material.getNormalTexture()]) {
      if (texture === null) continue;
      const current = owner.get(texture);
      if (current === undefined || cmp(spec.assetId, current) < 0) owner.set(texture, spec.assetId);
    }
  }
  for (const [texture, assetId] of owner) add(assetId, texture.getImage()?.byteLength ?? 0);

  return [...bytesByAsset]
    .map(([assetId, bytes]) => ({ assetId, bytes }))
    .sort((a, b) => b.bytes - a.bytes || cmp(a.assetId, b.assetId));
}
