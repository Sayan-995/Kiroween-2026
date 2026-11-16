import {
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  LinearSRGBColorSpace,
  MeshStandardMaterial,
  type Material,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Result } from '../data/layout/result.js';
import type { AssetEntry, AssetRegistry } from '../data/registry/types.js';
import type { AssetError } from '../ports/asset-error.js';
import type { AssetLoader, LoadedAsset } from './asset-loader.js';
import {
  applyEntrySettings,
  collectMaterials,
  createPrimitiveAsset,
  planTextureOverride,
} from './material-settings.js';

/** Turns PNG bytes into a Three.js texture. The default decodes through the browser with `createImageBitmap`. */
export type CreateTexture = (bytes: Uint8Array) => Promise<Texture>;

export interface BrowserAssetLoaderOptions {
  readonly registry: AssetRegistry;
  /** Base URL that registry `sourcePath` values are relative to, for example `/assets/`. */
  readonly baseUrl: string;
  readonly fetch?: typeof fetch;
  readonly createLoader?: () => GLTFLoader;
  readonly createTexture?: CreateTexture;
}

const defaultCreateTexture: CreateTexture = async (bytes) => {
  const bitmap = await createImageBitmap(new Blob([bytes.slice()], { type: 'image/png' }));
  return new Texture(bitmap);
};

function fail(error: AssetError): Result<LoadedAsset, AssetError> {
  return { ok: false, errors: [error] };
}

function joinUrl(base: string, path: string): string {
  const head = base.endsWith('/') ? base : `${base}/`;
  return head + path.split('/').map(encodeURIComponent).join('/');
}

function dirOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i + 1);
}

/** Wraps Three.js GLTFLoader with an injected base URL and applies the registry material settings. */
export function createBrowserAssetLoader(options: BrowserAssetLoaderOptions): AssetLoader {
  const { registry, baseUrl } = options;
  const doFetch = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const createLoader = options.createLoader ?? (() => new GLTFLoader());
  const createTexture = options.createTexture ?? defaultCreateTexture;

  async function fetchBytes(url: string): Promise<Uint8Array | undefined> {
    const response = await doFetch(url);
    if (!response.ok) return undefined;
    return new Uint8Array(await response.arrayBuffer());
  }

  async function prepareTexture(bytes: Uint8Array, file: string, srgb: boolean): Promise<Texture> {
    const texture = await createTexture(bytes);
    texture.name = file;
    texture.flipY = false;
    texture.colorSpace = srgb ? SRGBColorSpace : LinearSRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.needsUpdate = true;
    return texture;
  }

  async function loadPrimitive(entry: AssetEntry): Promise<Result<LoadedAsset, AssetError>> {
    const bytes = await fetchBytes(joinUrl(baseUrl, entry.sourcePath));
    if (bytes === undefined) {
      return fail({
        code: 'missing-texture',
        assetId: entry.id,
        file: entry.material.baseColorTexture,
        message: `Texture ${entry.material.baseColorTexture} for ${entry.id} is missing`,
      });
    }
    const texture = await prepareTexture(bytes, entry.material.baseColorTexture, true);
    return { ok: true, value: createPrimitiveAsset(entry, texture, bytes) };
  }

  async function loadModel(entry: AssetEntry): Promise<Result<LoadedAsset, AssetError>> {
    const dir = dirOf(entry.sourcePath);
    const files = new Set<string>(entry.dependencies.filter((d) => d.toLowerCase().endsWith('.png')));
    files.add(entry.material.baseColorTexture);
    if (entry.material.normalTexture !== undefined) files.add(entry.material.normalTexture);

    const textureFiles = new Map<string, Uint8Array>();
    for (const file of [...files].sort()) {
      const bytes = await fetchBytes(joinUrl(baseUrl, dir + file));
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

    const modelUrl = joinUrl(baseUrl, entry.sourcePath);
    const response = await doFetch(modelUrl);
    if (!response.ok) {
      return fail({
        code: 'missing-model',
        assetId: entry.id,
        file: entry.sourcePath,
        message: `Model file ${entry.sourcePath} for ${entry.id} is missing`,
      });
    }
    const isText = entry.sourcePath.toLowerCase().endsWith('.gltf');
    const data = isText ? await response.text() : await response.arrayBuffer();

    const gltf: GLTF = await createLoader().parseAsync(data, joinUrl(baseUrl, dir));
    const json = gltf.parser.json as {
      images?: { uri?: string }[];
      textures?: { source?: number }[];
      materials?: { pbrMetallicRoughness?: { baseColorTexture?: { index: number } } }[];
    };
    const uriOfMaterial = (material: Material): string => {
      const index = gltf.parser.associations.get(material)?.materials;
      const texIndex = index === undefined ? undefined : json.materials?.[index]?.pbrMetallicRoughness?.baseColorTexture?.index;
      const source = texIndex === undefined ? undefined : json.textures?.[texIndex]?.source;
      return (source === undefined ? undefined : json.images?.[source]?.uri) ?? '';
    };

    const materials = collectMaterials(gltf.scene).filter((m): m is MeshStandardMaterial => m instanceof MeshStandardMaterial);
    const used = materials.map(uriOfMaterial).filter((u) => u !== '');
    const override = planTextureOverride(used, entry.material.baseColorTexture) === 'override';

    const baseBytes = textureFiles.get(entry.material.baseColorTexture);
    const normalName = entry.material.normalTexture;
    const normalBytes = normalName === undefined ? undefined : textureFiles.get(normalName);
    const baseTexture = override && baseBytes !== undefined
      ? await prepareTexture(baseBytes, entry.material.baseColorTexture, true)
      : undefined;
    const normalTexture = normalBytes !== undefined && normalName !== undefined
      ? await prepareTexture(normalBytes, normalName, false)
      : undefined;

    for (const material of materials) {
      const uri = uriOfMaterial(material);
      if (baseTexture !== undefined && material.map !== null) material.map = baseTexture;
      if (normalTexture !== undefined && material.normalMap === null && material.map !== null
        && (override || uri === entry.material.baseColorTexture)) {
        material.normalMap = normalTexture;
      }
      applyEntrySettings(material, entry, material.alphaTest > 0);
    }

    gltf.scene.name = entry.id;
    return { ok: true, value: { root: gltf.scene, textureFiles } };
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
