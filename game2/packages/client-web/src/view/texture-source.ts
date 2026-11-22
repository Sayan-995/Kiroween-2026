import { Loader, NoColorSpace, SRGBColorSpace, Texture, TextureLoader } from 'three';
import type { ColorSpace, Material, Object3D, WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

/**
 * Where the game's textures and glTF models come from. `pnpm assets:prepare` writes a GPU-compressed `.ktx2` file (with mipmaps)
 * next to each plain picture, a `<name>.ktx2.gltf` next to each glTF, and a meshopt-compressed `<name>.meshopt.gltf` and
 * `<name>.ktx2.meshopt.gltf` next to those. When the GPU can use a compressed texture format and a mesh decoder is given,
 * the compressed files are loaded; otherwise, or when a compressed file is missing or cannot be read, the next file is loaded instead.
 */
export interface TextureSource {
  /** True when compressed files are tried first. */
  readonly compressed: boolean;
  /** Loads the picture at `url` (a `.png` or `.jpeg`), preferring the `.ktx2` file of the same name. */
  load(url: string, colorSpace: ColorSpace): Promise<Texture>;
  /** Loads the glTF or glb at `url`, trying the files of `gltfCandidatesOf` in turn. */
  loadGltf(url: string): Promise<GLTF>;
  /**
   * Replaces the textures that `deferredTextureHandler` stood in for in an FBX model with real ones from `load`.
   * Wrapping, repeat, offset and colour space are kept.
   */
  resolveDeferred(root: Object3D): Promise<void>;
  dispose(): void;
}

/** The `.ktx2` file next to a picture: `a/b.png` becomes `a/b.ktx2`. Query and hash are kept. */
export function ktx2UrlOf(url: string): string {
  const cut = url.search(/[?#]/);
  const path = cut < 0 ? url : url.slice(0, cut);
  const rest = cut < 0 ? '' : url.slice(cut);
  const dot = path.lastIndexOf('.');
  const slash = path.lastIndexOf('/');
  return `${dot > slash ? path.slice(0, dot) : path}.ktx2${rest}`;
}

/** The compressed variant of a model: `a/scene.gltf` becomes `a/scene.ktx2.gltf`, `a/trees.glb` becomes `a/trees.ktx2.glb`. Any other URL is returned unchanged. */
export function ktx2GltfUrlOf(url: string): string {
  return url.replace(/\.(gltf|glb)(?=$|[?#])/i, '.ktx2.$1');
}

/** The meshopt-compressed copy of a model: `a/scene.ktx2.gltf` becomes `a/scene.ktx2.meshopt.gltf`. Any other URL is returned unchanged. */
export function meshoptGltfUrlOf(url: string): string {
  return url.replace(/\.(gltf|glb)(?=$|[?#])/i, '.meshopt.$1');
}

/**
 * The files to try for the model at `url`, best first; the last is always `url` itself. With compressed textures:
 * KTX2 and meshopt, KTX2 only, plain. Without: meshopt, plain. `meshes` false leaves out the meshopt copies.
 */
export function gltfCandidatesOf(url: string, compressed: { readonly textures: boolean; readonly meshes: boolean }): string[] {
  const textured = compressed.textures ? ktx2GltfUrlOf(url) : url;
  const list = compressed.meshes ? [meshoptGltfUrlOf(textured), textured, url] : [textured, url];
  return list.filter((candidate, at) => list.indexOf(candidate) === at);
}

/** The meshopt decoder that three's `GLTFLoader` takes (three ships one in `three/addons/libs/meshopt_decoder.module.js`). */
export type MeshDecoder = Parameters<GLTFLoader['setMeshoptDecoder']>[0];

/** Runs `primary`; when it fails, reports why and runs `fallback`. */
export async function withFallback<T>(primary: () => Promise<T>, fallback: () => Promise<T>, report: (cause: unknown) => void): Promise<T> {
  try {
    return await primary();
  } catch (cause) {
    report(cause);
    return fallback();
  }
}

/** WebGL extensions of the GPU-compressed formats the Basis transcoder can produce. Without any of them KTX2 would be decoded to plain pixels. */
const COMPRESSED_FORMAT_EXTENSIONS = [
  'WEBGL_compressed_texture_astc',
  'EXT_texture_compression_bptc',
  'WEBGL_compressed_texture_s3tc',
  'WEBGL_compressed_texture_etc',
  'WEBGL_compressed_texture_etc1',
  'WEBGL_compressed_texture_pvrtc',
] as const;

export function hasCompressedFormat(has: (name: string) => boolean): boolean {
  return COMPRESSED_FORMAT_EXTENSIONS.some((name) => has(name));
}

const DEFERRED_FILE = 'deferredTextureFile';

/**
 * A texture loader for FBX models that fetches nothing: it returns an empty texture that remembers its file name.
 * `TextureSource.resolveDeferred` later loads the real picture (compressed when possible), so a picture is not downloaded twice.
 */
export class DeferredTextureLoader extends Loader<Texture> {
  override load(url: string): Texture {
    const texture = new Texture();
    texture.userData[DEFERRED_FILE] = this.manager.resolveURL(`${this.path}${url}`);
    return texture;
  }
}

/** Texture slots of three's materials that FBXLoader fills. */
const TEXTURE_SLOTS = ['map', 'emissiveMap', 'normalMap', 'bumpMap', 'specularMap', 'alphaMap', 'aoMap', 'lightMap', 'displacementMap', 'envMap', 'metalnessMap', 'roughnessMap'] as const;

export interface TextureSourceOptions {
  readonly renderer: WebGLRenderer;
  /** Folder (ending in `/`) that holds `basis_transcoder.js` and `basis_transcoder.wasm`, served by the game itself. */
  readonly transcoderPath: string;
  /** Turns compressed files off, for example from a URL switch. */
  readonly enabled: boolean;
  /** Reports a fallback once per cause. */
  readonly warn: (message: string) => void;
  /** Loads a plain picture. Defaults to three's `TextureLoader`. */
  readonly loadImage?: (url: string) => Promise<Texture>;
  /** Decoder for meshopt-compressed models. Without it only the uncompressed models are loaded. */
  readonly meshDecoder?: MeshDecoder;
  /** Loads a glTF file. Defaults to three's `GLTFLoader` (with the KTX2 loader and the mesh decoder set). For tests. */
  readonly loadModel?: (url: string) => Promise<GLTF>;
}

export function createTextureSource(options: TextureSourceOptions): TextureSource {
  const compressed = options.enabled && hasCompressedFormat((name) => options.renderer.extensions.has(name));
  const ktx2 = compressed ? new KTX2Loader().setTranscoderPath(options.transcoderPath).detectSupport(options.renderer) : undefined;
  const imageLoader = new TextureLoader();
  const loadImage = options.loadImage ?? ((url: string): Promise<Texture> => imageLoader.loadAsync(url));
  const gltfLoader = new GLTFLoader();
  if (ktx2 !== undefined) gltfLoader.setKTX2Loader(ktx2);
  if (options.meshDecoder !== undefined) gltfLoader.setMeshoptDecoder(options.meshDecoder);
  const loadModel = options.loadModel ?? ((url: string): Promise<GLTF> => gltfLoader.loadAsync(url));
  const warned = new Set<string>();
  const warnOnce = (message: string): void => {
    if (warned.has(message)) return;
    warned.add(message);
    options.warn(message);
  };
  const causeOf = (cause: unknown): string => (cause instanceof Error ? cause.message : String(cause));
  const report =
    (what: string) =>
    (cause: unknown): void => {
      warnOnce(`Compressed texture not used, loading the plain file instead (${what}: ${causeOf(cause)})`);
    };
  /** Tries each file in turn; a failure is reported and the next file is loaded. The last file's failure is the caller's. */
  const loadFirst = async (candidates: readonly string[]): Promise<GLTF> => {
    for (let at = 0; at < candidates.length - 1; at += 1) {
      const candidate = candidates[at] ?? '';
      try {
        return await loadModel(candidate);
      } catch (cause) {
        warnOnce(`Compressed model not used, loading ${candidates[at + 1] ?? ''} instead (${candidate}: ${causeOf(cause)})`);
      }
    }
    return loadModel(candidates[candidates.length - 1] ?? '');
  };

  const loadPlain = async (url: string, colorSpace: ColorSpace): Promise<Texture> => {
    const texture = await loadImage(url);
    texture.colorSpace = colorSpace;
    return texture;
  };

  const load = async (url: string, colorSpace: ColorSpace): Promise<Texture> => {
    // Pictures embedded in a model file have no file of their own, so there is no compressed copy.
    if (ktx2 === undefined || /^(blob|data):/i.test(url)) return loadPlain(url, colorSpace);
    return withFallback(
      async () => {
        const texture = await ktx2.loadAsync(ktx2UrlOf(url));
        // The file says whether it is sRGB; the caller's choice wins so that a data map is never read as colour.
        texture.colorSpace = colorSpace;
        return texture;
      },
      () => loadPlain(url, colorSpace),
      report(ktx2UrlOf(url)),
    );
  };

  return {
    compressed,
    load,
    async loadGltf(url: string): Promise<GLTF> {
      return loadFirst(gltfCandidatesOf(url, { textures: ktx2 !== undefined, meshes: options.meshDecoder !== undefined }));
    },
    async resolveDeferred(root: Object3D): Promise<void> {
      const materials = new Set<Material>();
      root.traverse((object) => {
        const material = (object as { material?: Material | Material[] }).material;
        if (material === undefined) return;
        for (const one of Array.isArray(material) ? material : [material]) materials.add(one);
      });
      const loaded = new Map<string, Promise<Texture>>();
      const jobs: Promise<void>[] = [];
      for (const material of materials) {
        const slots = material as unknown as Record<string, unknown>;
        for (const slot of TEXTURE_SLOTS) {
          const stand = slots[slot];
          if (!(stand instanceof Texture)) continue;
          const file = stand.userData[DEFERRED_FILE] as string | undefined;
          if (file === undefined) continue;
          const colorSpace = stand.colorSpace === SRGBColorSpace ? SRGBColorSpace : NoColorSpace;
          const key = `${file}|${colorSpace}`;
          let promise = loaded.get(key);
          if (promise === undefined) {
            promise = load(file, colorSpace);
            loaded.set(key, promise);
          }
          jobs.push(
            promise.then(
              (texture) => {
                const real = texture.clone();
                real.wrapS = stand.wrapS;
                real.wrapT = stand.wrapT;
                real.repeat.copy(stand.repeat);
                real.offset.copy(stand.offset);
                real.name = stand.name;
                slots[slot] = real;
                material.needsUpdate = true;
              },
              () => {
                // Neither file could be read: the slot is left empty, as FBXLoader does for a missing picture.
                slots[slot] = null;
                material.needsUpdate = true;
              },
            ),
          );
        }
      }
      await Promise.all(jobs);
    },
    dispose(): void {
      ktx2?.dispose();
    },
  };
}
