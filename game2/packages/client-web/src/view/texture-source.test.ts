import { describe, expect, it } from 'vitest';
import { LoadingManager, MeshStandardMaterial, Mesh, BoxGeometry, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture } from 'three';
import type { WebGLRenderer } from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DeferredTextureLoader, createTextureSource, gltfCandidatesOf, hasCompressedFormat, ktx2GltfUrlOf, ktx2UrlOf, meshoptGltfUrlOf, withFallback } from './texture-source.js';

describe('compressed file names', () => {
  it('puts .ktx2 in place of the picture extension and keeps the query', () => {
    expect(ktx2UrlOf('/assets/m16/textures/m16_M16A3_Normal.png')).toBe('/assets/m16/textures/m16_M16A3_Normal.ktx2');
    expect(ktx2UrlOf('/assets/transform/panorama.jpeg?v=2')).toBe('/assets/transform/panorama.ktx2?v=2');
    expect(ktx2UrlOf('/assets/a.b/file')).toBe('/assets/a.b/file.ktx2');
  });

  it('names the compressed model next to the plain one', () => {
    expect(ktx2GltfUrlOf('/assets/terrain/scene.gltf')).toBe('/assets/terrain/scene.ktx2.gltf');
    expect(ktx2GltfUrlOf('/assets/trees/trees.glb')).toBe('/assets/trees/trees.ktx2.glb');
    expect(ktx2GltfUrlOf('/assets/x.fbx')).toBe('/assets/x.fbx');
  });

  it('names the meshopt copy and tries the best model first, ending with the plain file', () => {
    expect(meshoptGltfUrlOf('/assets/terrain/scene.ktx2.gltf')).toBe('/assets/terrain/scene.ktx2.meshopt.gltf');
    expect(gltfCandidatesOf('/assets/trees/trees.glb', { textures: true, meshes: true })).toEqual(['/assets/trees/trees.ktx2.meshopt.glb', '/assets/trees/trees.ktx2.glb', '/assets/trees/trees.glb']);
    expect(gltfCandidatesOf('/assets/trees/trees.glb', { textures: false, meshes: true })).toEqual(['/assets/trees/trees.meshopt.glb', '/assets/trees/trees.glb']);
    expect(gltfCandidatesOf('/assets/trees/trees.glb', { textures: true, meshes: false })).toEqual(['/assets/trees/trees.ktx2.glb', '/assets/trees/trees.glb']);
    expect(gltfCandidatesOf('/assets/trees/trees.glb', { textures: false, meshes: false })).toEqual(['/assets/trees/trees.glb']);
  });
});

describe('loadGltf', () => {
  it('falls back to the next file with one warning when a compressed model cannot be read', async () => {
    const renderer = { extensions: { has: (): boolean => false } } as unknown as WebGLRenderer;
    const requested: string[] = [];
    const warnings: string[] = [];
    const model = {} as GLTF;
    const source = createTextureSource({
      renderer,
      transcoderPath: '/assets/basis/',
      enabled: true,
      warn: (message) => warnings.push(message),
      meshDecoder: MeshoptDecoder,
      loadModel: (url) => {
        requested.push(url);
        return url.includes('.meshopt.') ? Promise.reject(new Error('decode failed')) : Promise.resolve(model);
      },
    });
    await expect(source.loadGltf('/assets/trees/trees.glb')).resolves.toBe(model);
    expect(requested).toEqual(['/assets/trees/trees.meshopt.glb', '/assets/trees/trees.glb']);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('decode failed');
    source.dispose();
  });
});

describe('withFallback', () => {
  it('uses the primary result when it works and the fallback, with a report, when it fails', async () => {
    const reports: unknown[] = [];
    await expect(withFallback(async () => 'ktx2', async () => 'png', (c) => reports.push(c))).resolves.toBe('ktx2');
    expect(reports).toEqual([]);
    await expect(withFallback(async () => Promise.reject(new Error('404')), async () => 'png', (c) => reports.push(c))).resolves.toBe('png');
    expect(reports).toHaveLength(1);
  });
});

describe('hasCompressedFormat', () => {
  it('needs at least one compressed format the transcoder can target', () => {
    expect(hasCompressedFormat(() => false)).toBe(false);
    expect(hasCompressedFormat((name) => name === 'WEBGL_compressed_texture_etc')).toBe(true);
    expect(hasCompressedFormat((name) => name === 'EXT_color_buffer_float')).toBe(false);
  });
});

describe('deferred FBX textures', () => {
  it('stand-ins fetch nothing, and an unsupported GPU gets the plain picture with the stand-in settings kept', async () => {
    const manager = new LoadingManager();
    const deferred = new DeferredTextureLoader(manager).setPath('/assets/fpp/textures/');
    const stand = deferred.load('glove.png') as Texture;
    stand.wrapS = RepeatWrapping;
    stand.repeat.set(2, 3);
    stand.colorSpace = SRGBColorSpace;
    const normalStand = deferred.load('glove_normal.png') as Texture;
    const material = new MeshStandardMaterial({ map: stand, normalMap: normalStand });
    const root = new Mesh(new BoxGeometry(), material);

    // No compressed format: the source never makes a KTX2 loader and goes straight to the plain files.
    const renderer = { extensions: { has: (): boolean => false } } as unknown as WebGLRenderer;
    const requested: string[] = [];
    const loadImage = (url: string): Promise<Texture> => {
      requested.push(url);
      return Promise.resolve(new Texture());
    };
    const source = createTextureSource({ renderer, transcoderPath: '/assets/basis/', enabled: true, warn: () => undefined, loadImage });
    expect(source.compressed).toBe(false);
    await source.resolveDeferred(root);

    expect(requested).toEqual(['/assets/fpp/textures/glove.png', '/assets/fpp/textures/glove_normal.png']);
    expect(material.map).not.toBe(stand);
    expect(material.map?.wrapS).toBe(RepeatWrapping);
    expect(material.map?.repeat.toArray()).toEqual([2, 3]);
    expect(material.map?.colorSpace).toBe(SRGBColorSpace);
    expect(material.normalMap?.colorSpace).toBe(NoColorSpace);
    source.dispose();
  });

  it('leaves the slot empty when no file can be read', async () => {
    const deferred = new DeferredTextureLoader(new LoadingManager());
    const material = new MeshStandardMaterial({ map: deferred.load('/missing.png') as Texture });
    const renderer = { extensions: { has: (): boolean => false } } as unknown as WebGLRenderer;
    const source = createTextureSource({ renderer, transcoderPath: '/assets/basis/', enabled: true, warn: () => undefined, loadImage: () => Promise.reject(new Error('404')) });
    await source.resolveDeferred(new Mesh(new BoxGeometry(), material));
    expect(material.map).toBeNull();
  });
});
