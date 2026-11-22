import { DoubleSide, MeshStandardMaterial, ShaderChunk, Vector2 } from 'three';
import { CLOUD_SHADOW_GLSL } from './cloud-shadow.js';
import type { IUniform, Texture } from 'three';

export interface PlantMaterialOptions {
  /** Leaf picture with a transparent background. Leave out for geometry that has its own shape. */
  readonly map?: Texture;
  readonly time: IUniform<number>;
  /** Plants shrink to nothing between these two camera distances, so they never pop. */
  readonly fadeStart: number;
  readonly fadeEnd: number;
  /** Optional shared fade range (x = start, y = end). The owner can change it later and the material follows; it starts from the two numbers above. */
  readonly fade?: IUniform<Vector2>;
  /** How far the tips move in the wind, in metres at scale 1. */
  readonly sway: number;
  /** Noise picture for the cloud shadows that pass over the plants, so they match the ground. */
  readonly cloudNoise: Texture;
}

const FRAGMENT_NORMAL = ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0');

/** A leaf-card material for instanced plants: fades with distance, sways in the wind, and lights both sides alike. */
export function createPlantMaterial(options: PlantMaterialOptions): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    side: DoubleSide,
    vertexColors: true,
    roughness: 0.88,
    metalness: 0,
    ...(options.map === undefined ? {} : { map: options.map, alphaTest: 0.5, alphaToCoverage: true }),
  });
  material.onBeforeCompile = (shader): void => {
    shader.uniforms['uTime'] = options.time;
    shader.uniforms['uFade'] = options.fade ?? { value: new Vector2(options.fadeStart, options.fadeEnd) };
    shader.uniforms['uSway'] = { value: options.sway };
    shader.uniforms['uCloudNoise'] = { value: options.cloudNoise };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec2 uFade;\nuniform float uSway;\nvarying vec2 vCloudXZ;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 iw = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float fade = 1.0 - smoothstep(uFade.x, uFade.y, distance(iw, cameraPosition));
  transformed *= fade;
  float tip = uv.y * uv.y;
  float ph = iw.x * 0.41 + iw.z * 0.29 + position.x * 2.3 + position.z * 1.7;
  // Wind: gusts roll across the land in one direction and lean the plants with them, with a small flutter on top.
  vec2 windDir = vec2(0.86, 0.51);
  float along = dot(iw.xz, windDir);
  float gustSlow = sin(along * 0.045 - uTime * 0.8) * 0.5 + 0.5;
  float gustFast = sin(along * 0.14 - uTime * 1.9 + 1.7) * 0.5 + 0.5;
  float lean = (0.25 + 0.75 * gustSlow) * (0.6 + 0.4 * gustFast);
  transformed.xz += windDir * lean * tip * uSway * 1.5;
  transformed.x += (sin(uTime * 1.7 + ph) * 0.6 + sin(uTime * 3.1 + ph * 2.0) * 0.4) * tip * uSway * (0.5 + 0.8 * gustFast);
  transformed.z += cos(uTime * 1.3 + ph * 1.2) * 0.6 * tip * uSway * (0.5 + 0.8 * gustFast);
  vCloudXZ = iw.xz;
}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform sampler2D uCloudNoise;\nvarying vec2 vCloudXZ;\n${CLOUD_SHADOW_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= cloudShadow(vCloudXZ, uTime, uCloudNoise);')
      .replace('#include <normal_fragment_begin>', FRAGMENT_NORMAL);
  };
  material.customProgramCacheKey = (): string => `plant2-${options.map === undefined ? 'blades' : 'cards'}`;
  return material;
}
