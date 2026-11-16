import { NodeIO } from '@gltf-transform/core';
import type { Accessor, Document, Material as GltfMaterial, Node as GltfNode, Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import type { Transform } from '@gltf-transform/extensions';
import { readFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  Group,
  LinearSRGBColorSpace,
  Mesh,
  MeshStandardMaterial,
  MirroredRepeatWrapping,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector2,
  type Object3D,
  type Wrapping,
} from 'three';
import type { Result } from '../data/layout/result.js';
import type { AssetEntry, AssetRegistry } from '../data/registry/types.js';
import type { AssetError } from '../ports/asset-error.js';
import type { AssetLoader, LoadedAsset } from './asset-loader.js';
import {
  applyEntrySettings,
  applyUvTransform,
  createPrimitiveAsset,
  isIdentityTransform,
  planTextureOverride,
  type UvTransform,
} from './material-settings.js';

/** Reads a file, or returns undefined when it does not exist. */
export type ReadBytes = (path: string) => Promise<Uint8Array | undefined>;

export interface NodeAssetLoaderOptions {
  readonly registry: AssetRegistry;
  /** Directory that registry `sourcePath` values are relative to (the `assets` folder). */
  readonly assetRoot: string;
  /** Injected file access, defaults to the file system. */
  readonly readBytes?: ReadBytes;
}

const fsReadBytes: ReadBytes = async (path) => {
  try {
    return new Uint8Array(await readFile(path));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};

function fail(error: AssetError): Result<LoadedAsset, AssetError> {
  return { ok: false, errors: [error] };
}

function toWrap(code: number | null): Wrapping {
  if (code === 33071) return ClampToEdgeWrapping;
  if (code === 33648) return MirroredRepeatWrapping;
  return RepeatWrapping;
}

function toAttribute(accessor: Accessor): BufferAttribute {
  const array = accessor.getArray();
  if (array === null) throw new Error('accessor has no data');
  return new BufferAttribute(array.slice() as never, accessor.getElementSize(), accessor.getNormalized());
}

function toGeometry(primitive: Primitive): BufferGeometry | undefined {
  if (primitive.getMode() !== 4) return undefined;
  const position = primitive.getAttribute('POSITION');
  if (position === null) return undefined;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', toAttribute(position));
  const normal = primitive.getAttribute('NORMAL');
  if (normal !== null) geometry.setAttribute('normal', toAttribute(normal));
  const uv = primitive.getAttribute('TEXCOORD_0');
  if (uv !== null) geometry.setAttribute('uv', toAttribute(uv));
  const indices = primitive.getIndices();
  if (indices !== null) {
    const raw = indices.getArray();
    if (raw !== null) {
      const typed = raw instanceof Uint32Array ? raw.slice() : Uint16Array.from(raw);
      geometry.setIndex(new BufferAttribute(typed, 1));
    }
  }
  return geometry;
}

function transformOf(material: GltfMaterial): UvTransform | undefined {
  const ext = material.getBaseColorTextureInfo()?.getExtension<Transform>('KHR_texture_transform') ?? null;
  if (ext === null) return undefined;
  const offset = ext.getOffset();
  const scale = ext.getScale();
  const t: UvTransform = {
    offset: [offset[0], offset[1]],
    scale: [scale[0], scale[1]],
    rotation: ext.getRotation(),
  };
  return isIdentityTransform(t) ? undefined : t;
}

/** Wraps `@gltf-transform/core` NodeIO. Reads .gltf with .bin and .glb, builds Three.js objects and keeps PNG bytes. */
export function createNodeAssetLoader(options: NodeAssetLoaderOptions): AssetLoader {
  const { registry, assetRoot } = options;
  const readBytes = options.readBytes ?? fsReadBytes;

  async function loadPrimitive(entry: AssetEntry): Promise<Result<LoadedAsset, AssetError>> {
    const bytes = await readBytes(join(assetRoot, entry.sourcePath));
    if (bytes === undefined) {
      return fail({
        code: 'missing-texture',
        assetId: entry.id,
        file: entry.material.baseColorTexture,
        message: `Texture ${entry.material.baseColorTexture} for ${entry.id} is missing`,
      });
    }
    return { ok: true, value: createPrimitiveAsset(entry, new Texture(), bytes) };
  }

  async function loadModel(entry: AssetEntry): Promise<Result<LoadedAsset, AssetError>> {
    const modelPath = join(assetRoot, entry.sourcePath);
    const modelDir = dirname(modelPath);
    const registryFiles = new Set<string>(
      entry.dependencies.filter((d) => d.toLowerCase().endsWith('.png')),
    );
    registryFiles.add(entry.material.baseColorTexture);
    if (entry.material.normalTexture !== undefined) registryFiles.add(entry.material.normalTexture);

    // Every texture file is checked before the model is read, so nothing partial is returned.
    const textureFiles = new Map<string, Uint8Array>();
    for (const file of [...registryFiles].sort()) {
      const bytes = await readBytes(join(modelDir, file));
      if (bytes === undefined) {
        return fail({
          code: 'missing-texture',
          assetId: entry.id,
          file,
          message: `Texture ${file} for ${entry.id} is missing`,
        });
      }
      textureFiles.set(file, bytes);
    }

    let document: Document;
    try {
      const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
      document = await io.read(modelPath);
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === 'ENOENT') {
        const file = err.path !== undefined ? basename(err.path) : basename(modelPath);
        return fail({
          code: file.toLowerCase().endsWith('.png') ? 'missing-texture' : 'missing-model',
          assetId: entry.id,
          file,
          message: `File ${file} for ${entry.id} is missing`,
        });
      }
      return fail({ code: 'load-failed', assetId: entry.id, file: basename(modelPath), message: `Cannot read ${entry.id}: ${err.message}` });
    }

    const root = document.getRoot();
    const scene = root.getDefaultScene() ?? root.listScenes()[0];
    if (scene === undefined) {
      return fail({ code: 'load-failed', assetId: entry.id, file: basename(modelPath), message: `${entry.id} has no scene` });
    }

    const baseUri = (m: GltfMaterial): string => m.getBaseColorTexture()?.getURI() ?? '';
    const used = root.listMaterials().map(baseUri).filter((u) => u !== '');
    const override = planTextureOverride(used, entry.material.baseColorTexture) === 'override';

    const textures = new Map<string, Texture>();
    const textureFor = (file: string, srgb: boolean, wrapS: number | null, wrapT: number | null, transform?: UvTransform): Texture => {
      const key = `${file}|${srgb}|${wrapS}|${wrapT}|${JSON.stringify(transform ?? null)}`;
      const cached = textures.get(key);
      if (cached !== undefined) return cached;
      // The image is left undecoded, the PNG bytes travel in textureFiles.
      const texture = new Texture();
      texture.name = file;
      texture.flipY = false;
      texture.colorSpace = srgb ? SRGBColorSpace : LinearSRGBColorSpace;
      texture.wrapS = toWrap(wrapS);
      texture.wrapT = toWrap(wrapT);
      texture.userData['file'] = file;
      if (transform !== undefined) applyUvTransform(texture, transform);
      textures.set(key, texture);
      return texture;
    };

    const materials = new Map<GltfMaterial, MeshStandardMaterial>();
    const materialFor = (m: GltfMaterial | null): MeshStandardMaterial => {
      const key = m ?? ({} as GltfMaterial);
      const cached = m === null ? undefined : materials.get(key);
      if (cached !== undefined) return cached;
      const out = new MeshStandardMaterial();
      out.name = m?.getName() ?? entry.id;
      if (m !== null) {
        const f = m.getBaseColorFactor();
        out.color = new Color().setRGB(f[0], f[1], f[2], LinearSRGBColorSpace);
        out.metalness = m.getMetallicFactor();
        out.roughness = m.getRoughnessFactor();
        out.opacity = f[3];
        const info = m.getBaseColorTextureInfo();
        const baseFile = baseUri(m);
        if (baseFile !== '') {
          const file = override ? entry.material.baseColorTexture : baseFile;
          out.map = textureFor(file, true, info?.getWrapS() ?? null, info?.getWrapT() ?? null, transformOf(m));
          if (!textureFiles.has(file)) {
            const tex = m.getBaseColorTexture();
            const image = tex?.getImage();
            if (image != null) textureFiles.set(file, image.slice());
          }
        }
        const normal = m.getNormalTexture();
        const normalInfo = m.getNormalTextureInfo();
        const normalFile = normal !== null ? normal.getURI() : override || baseFile === entry.material.baseColorTexture ? entry.material.normalTexture : undefined;
        if (normalFile !== undefined && normalFile !== '') {
          out.normalMap = textureFor(normalFile, false, normalInfo?.getWrapS() ?? null, normalInfo?.getWrapT() ?? null);
          const scale = m.getNormalScale();
          out.normalScale = new Vector2(scale, scale);
          if (!textureFiles.has(normalFile) && normal !== null) {
            const image = normal.getImage();
            if (image !== null) textureFiles.set(normalFile, image.slice());
          }
        }
        out.transparent = m.getAlphaMode() === 'BLEND';
        if (m.getAlphaMode() === 'MASK') out.alphaTest = m.getAlphaCutoff();
        applyEntrySettings(out, entry, m.getAlphaMode() === 'MASK');
      } else {
        applyEntrySettings(out, entry, false);
      }
      if (m !== null) materials.set(key, out);
      return out;
    };

    const build = (node: GltfNode): Object3D => {
      const group = new Group();
      group.name = node.getName();
      group.position.fromArray(node.getTranslation());
      group.quaternion.fromArray(node.getRotation());
      group.scale.fromArray(node.getScale());
      const mesh = node.getMesh();
      if (mesh !== null) {
        for (const primitive of mesh.listPrimitives()) {
          const geometry = toGeometry(primitive);
          if (geometry === undefined) continue;
          const child = new Mesh(geometry, materialFor(primitive.getMaterial()));
          child.name = mesh.getName();
          group.add(child);
        }
      }
      for (const c of node.listChildren()) group.add(build(c));
      return group;
    };

    const out = new Group();
    out.name = entry.id;
    for (const child of scene.listChildren()) out.add(build(child));
    return { ok: true, value: { root: out, textureFiles } };
  }

  return {
    async load(assetId) {
      const entry = registry.get(assetId);
      if (entry === undefined) {
        return fail({ code: 'unknown-asset', assetId, message: `Asset ${assetId} is not in the registry` });
      }
      try {
        return entry.kind === 'model' ? await loadModel(entry) : await loadPrimitive(entry);
      } catch (error) {
        return fail({ code: 'load-failed', assetId, message: `Cannot load ${assetId}: ${(error as Error).message}` });
      }
    },
  };
}
