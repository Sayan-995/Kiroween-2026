import { Box3, ShaderChunk } from 'three';
import type { BufferGeometry, IUniform, Mesh, MeshStandardMaterial } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { createBarkNormalMap } from './bark-normal.js';
import { addFade } from './tree-fade.js';
import { shrinkTexture } from './texture-size.js';
import type { TextureSource } from '../texture-source.js';

/** One shape of tree at one level of detail. */
export interface TreeDetail {
  readonly bark: BufferGeometry;
  readonly leaves: BufferGeometry;
}

/** One shape of tree, with its levels of detail from the most detailed to the least. Standing on y = 0 at x = z = 0. */
export interface TreeVariant {
  readonly levels: readonly TreeDetail[];
  readonly height: number;
  /** Widest distance from the trunk to any leaf. */
  readonly reach: number;
}

export interface TreeModels {
  readonly variants: readonly TreeVariant[];
  /** Short trunks for the spots that have no tree. Standing on y = 0. */
  readonly stumps: readonly BufferGeometry[];
  readonly bark: MeshStandardMaterial;
  readonly leaves: MeshStandardMaterial;
  dispose(): void;
}

const LEVEL_COUNT = 3;

/**
 * Every tree leans and bends a little in its own way. The bend is worked out from where the tree stands, so it needs no extra data
 * per tree, and it grows with height so the root stays put.
 */
export const TREE_BEND = /* glsl */ `
#ifdef USE_INSTANCING
{
  vec2 bendSeed = vec2(instanceMatrix[3].x * 12.9898 + instanceMatrix[3].z * 78.233, instanceMatrix[3].x * 39.346 + instanceMatrix[3].z * 11.135);
  vec2 bend = fract(sin(bendSeed) * 43758.5453) - 0.5;
  float bendHeight = clamp(transformed.y / 14.0, 0.0, 1.0);
  transformed.xz += bend * 2.4 * bendHeight * bendHeight;
}
#endif
`;

const LEAF_SWAY = /* glsl */ `
{
  vec4 swayPoint = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    swayPoint = instanceMatrix * swayPoint;
  #endif
  vec3 swayWorld = (modelMatrix * swayPoint).xyz;
  float swayPhase = swayWorld.x * 0.31 + swayWorld.z * 0.23;
  float swayHeight = clamp(transformed.y / 12.0, 0.0, 1.0);
  transformed.x += (sin(uTime * 1.25 + swayPhase) * 0.5 + sin(uTime * 2.9 + swayPhase * 2.3) * 0.2) * 0.1 * swayHeight;
  transformed.z += (cos(uTime * 1.05 + swayPhase * 1.1) * 0.4 + sin(uTime * 3.3 + swayPhase * 3.1) * 0.15) * 0.1 * swayHeight;
}
`;

/** Leaf colour: paler and a little greyer than the picture, so crowns do not glare. */
const LEAF_PALE = /* glsl */ `
float paleLuma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
diffuseColor.rgb = mix(vec3(paleLuma), diffuseColor.rgb, 0.66) * 1.08;
`;

/** The back of a leaf is lit like its front: the normals already point out of the crown. */
const FRONT_FACING_NORMAL = ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0');

function patchLeaves(material: MeshStandardMaterial, time: IUniform<number>): void {
  material.roughness = 1;
  material.metalness = 0;
  material.onBeforeCompile = (shader): void => {
    shader.uniforms['uTime'] = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${TREE_BEND}\n${LEAF_SWAY}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>\n${LEAF_PALE}`)
      .replace('#include <normal_fragment_begin>', FRONT_FACING_NORMAL);
    addFade(shader);
  };
  material.customProgramCacheKey = (): string => 'tree-leaves-4';
  material.needsUpdate = true;
}

function patchBark(material: MeshStandardMaterial): void {
  material.roughness = 1;
  material.metalness = 0;
  material.onBeforeCompile = (shader): void => {
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${TREE_BEND}`);
    addFade(shader);
  };
  material.customProgramCacheKey = (): string => 'tree-bark-3';
  material.needsUpdate = true;
}
function standardMaterialOf(mesh: Mesh): MeshStandardMaterial | undefined {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return material !== undefined && (material as MeshStandardMaterial).isMeshStandardMaterial === true ? (material as MeshStandardMaterial) : undefined;
}

/** Downloads the cut-out trees made by `pnpm assets:trees`. */
export function downloadTreeModels(url: string, textures?: TextureSource): Promise<GLTF> {
  // The compressed copy keeps the bark as a plain picture, because the bark relief below is made from its pixels.
  return textures === undefined ? new GLTFLoader().loadAsync(url) : textures.loadGltf(url);
}
/** Builds the trees from the downloaded file. Throws when the download failed or the file does not have the expected parts. */
export async function loadTreeModels(download: Promise<GLTF>, doc: Document, anisotropy: number, time: IUniform<number>): Promise<TreeModels> {
  const gltf = await download;
  const parts = new Map<string, Mesh>();
  gltf.scene.traverse((child) => {
    if ((child as Mesh).isMesh === true) parts.set(child.name, child as Mesh);
  });

  const variants: TreeVariant[] = [];
  let bark: MeshStandardMaterial | undefined;
  let leaves: MeshStandardMaterial | undefined;
  for (let variant = 0; parts.has(`v${variant}_lod0_bark`); variant += 1) {
    const levels: TreeDetail[] = [];
    for (let lod = 0; lod < LEVEL_COUNT; lod += 1) {
      const barkMesh = parts.get(`v${variant}_lod${lod}_bark`);
      const leafMesh = parts.get(`v${variant}_lod${lod}_leaves`);
      if (barkMesh === undefined || leafMesh === undefined) throw new Error(`tree ${variant} has no level ${lod}`);
      bark ??= standardMaterialOf(barkMesh);
      leaves ??= standardMaterialOf(leafMesh);
      levels.push({ bark: barkMesh.geometry, leaves: leafMesh.geometry });
    }
    const first = levels[0];
    if (first === undefined) continue;
    first.leaves.computeBoundingBox();
    const box = first.leaves.boundingBox ?? new Box3();
    variants.push({ levels, height: Math.max(1, box.max.y), reach: Math.max(Math.abs(box.min.x), Math.abs(box.max.x), Math.abs(box.min.z), Math.abs(box.max.z)) });
  }
  const stumps: BufferGeometry[] = [];
  for (let n = 0; parts.has(`stump${n}`); n += 1) {
    const part = parts.get(`stump${n}`);
    if (part !== undefined) stumps.push(part.geometry);
  }
  if (variants.length === 0 || bark === undefined || leaves === undefined) throw new Error('the tree file has no trees');

  const barkMaterial: MeshStandardMaterial = bark;
  const leafMaterial: MeshStandardMaterial = leaves;
  if (barkMaterial.map !== null) {
    shrinkTexture(doc, barkMaterial.map, 1024);
    barkMaterial.map.anisotropy = anisotropy;
    const relief = createBarkNormalMap(doc, barkMaterial.map, 1024, 2, anisotropy);
    if (relief !== undefined) {
      barkMaterial.normalMap = relief;
      barkMaterial.needsUpdate = true;
    }
  }
  if (leafMaterial.map !== null) leafMaterial.map.anisotropy = anisotropy;
  patchLeaves(leafMaterial, time);
  patchBark(barkMaterial);

  return {
    variants,
    stumps,
    bark: barkMaterial,
    leaves: leafMaterial,
    dispose(): void {
      for (const variant of variants) {
        for (const level of variant.levels) {
          level.bark.dispose();
          level.leaves.dispose();
        }
      }
      for (const stump of stumps) stump.dispose();
      for (const material of [barkMaterial, leafMaterial]) {
        material.map?.dispose();
        material.normalMap?.dispose();
        material.dispose();
      }
    },
  };
}
