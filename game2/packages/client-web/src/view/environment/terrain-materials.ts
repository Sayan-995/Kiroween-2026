import { DoubleSide, MeshDepthMaterial, MeshStandardMaterial, ShaderChunk } from 'three';
import { CLOUD_SHADOW_GLSL } from './cloud-shadow.js';
import type { IUniform, Material, Texture, Vector4, WebGLProgramParametersWithUniforms } from 'three';

/** Textures and the clock the patched terrain shaders read. One set per game, passed in. */
export interface TerrainShaderInputs {
  readonly time: IUniform<number>;
  readonly noise: Texture;
  readonly gradient: Texture;
  /** Where trunks and crowns are, as a picture of the map (r: near a trunk, g: under a crown). */
  readonly treeMask: Texture;
  /** minX, minZ, 1 / width, 1 / depth of the picture. */
  readonly treeMaskRect: Vector4;
}

const WORLD_VARYINGS_VERTEX = /* glsl */ `
varying vec3 vWPos;
varying vec3 vWNormal;
`;

const WORLD_VARYINGS_FRAGMENT = /* glsl */ `
varying vec3 vWPos;
varying vec3 vWNormal;
uniform sampler2D uNoise;
uniform sampler2D uGrad;
uniform float uTime;
${CLOUD_SHADOW_GLSL}
`;

function patchVertex(shader: WebGLProgramParametersWithUniforms, afterProject: string, beforeProject = ''): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${WORLD_VARYINGS_VERTEX}\nuniform float uTime;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${beforeProject}`)
    .replace(
      '#include <project_vertex>',
      `#include <project_vertex>
{
  vec4 wp4 = vec4(transformed, 1.0);
  mat3 nm = mat3(modelMatrix);
  #ifdef USE_INSTANCING
    wp4 = instanceMatrix * wp4;
    nm = nm * mat3(instanceMatrix);
  #endif
  vWPos = (modelMatrix * wp4).xyz;
  vWNormal = normalize(nm * objectNormal);
}
${afterProject}`,
    );
}

function bindInputs(shader: WebGLProgramParametersWithUniforms, inputs: TerrainShaderInputs): void {
  shader.uniforms['uTime'] = inputs.time;
  shader.uniforms['uNoise'] = { value: inputs.noise };
  shader.uniforms['uGrad'] = { value: inputs.gradient };
  shader.uniforms['uTreeMask'] = { value: inputs.treeMask };
  shader.uniforms['uTreeMaskRect'] = { value: inputs.treeMaskRect };
}

const GROUND_PARS = /* glsl */ `
uniform sampler2D uTreeMask;
uniform vec4 uTreeMaskRect;
uniform float uWaterSimple;
uniform float uSeeThrough;
uniform float uSeaOn;
uniform float uSeaLevel;
`;

/** Height in metres up to which painted blue is full water, and above which none is. The sea lies at about 4 to 5 m. */
const SEA_FULL_M = 6.5;
export const SEA_NONE_M = 9;
/** Height of the island's sea: the model's painted sea is a flat area of ground at 4.0 m. */
export const SEA_LEVEL_M = 4.0;
/** Painted water up to this many metres above sea level belongs to the sea plane (the ground does not draw it). */
export const SEA_SHORE_M = 0.35;
/** Upward part of the ground normal below which painted blue is no water at all, and above which it is full water. */
const WATER_FLAT_FROM = 0.86;
const WATER_FLAT_FULL = 0.96;

const GROUND_COLOR = /* glsl */ `
vec3 gN = normalize(vWNormal);
float gDist = length(vViewPosition);
float gSlope = 1.0 - gN.y;
vec3 gBase = diffuseColor.rgb;
// The painted shore fades from blue to white; counting the bluish half of that fade as water keeps the pale band narrow.
float gPainted = smoothstep(-0.01, 0.06, gBase.b - max(gBase.r, gBase.g));
// The painted colour also has blue patches high on the hills, where no water can be. Water exists only near the sea
// (${SEA_FULL_M} m and below, gone by ${SEA_NONE_M} m); a blue patch above that is drawn as plain ground.
float gSea = 1.0 - smoothstep(${SEA_FULL_M.toFixed(1)}, ${SEA_NONE_M.toFixed(1)}, vWPos.y);
// Water lies flat: blue paint on a slope (the sides of some hills by the sea) is ground as well.
gSea *= smoothstep(${WATER_FLAT_FROM.toFixed(2)}, ${WATER_FLAT_FULL.toFixed(2)}, gN.y);
float gWater = gPainted * gSea;
gBase.b = mix(gBase.b, min(gBase.b, max(gBase.r, gBase.g)), gPainted * (1.0 - gSea));
float gLum = dot(gBase, vec3(0.299, 0.587, 0.114));
float gBaked = clamp((gBase.g - max(gBase.r, gBase.b)) * 10.0, 0.0, 1.0);
float gSand = smoothstep(0.20, 0.38, gLum);
float gFlat = smoothstep(0.84, 0.95, gN.y);
float gGreen = 0.0;
float gNear = 1.0 - smoothstep(30.0, 170.0, gDist);

vec2 gP = vWPos.xz;
float gCoarse = mix(texture2D(uNoise, gP * 0.011).b, texture2D(uNoise, mat2(0.8, -0.6, 0.6, 0.8) * gP * 0.029 + 0.37).b, 0.5);
float gFine = 0.5;
float gMid = 0.5;
float gMicro = 0.5;
vec3 gPert = vec3(0.0);
vec3 gRipple = vec3(0.0);
float gFoam = 0.0;
if (gNear > 0.0) {
  vec3 gW = pow(abs(gN), vec3(4.0));
  gW /= (gW.x + gW.y + gW.z);
  vec4 tY = texture2D(uNoise, vWPos.xz * 0.33);
  vec4 tX = texture2D(uNoise, vWPos.zy * 0.33);
  vec4 tZ = texture2D(uNoise, vWPos.xy * 0.33);
  gFine = tY.r * gW.y + tX.r * gW.x + tZ.r * gW.z;
  gMid = tY.g * gW.y + tX.g * gW.x + tZ.g * gW.z;
  gMicro = texture2D(uNoise, vWPos.xz * 1.9 + 0.21).r;
  vec2 gG = texture2D(uGrad, vWPos.xz * 0.9).rg - 0.5;
  vec2 gG2 = texture2D(uGrad, vWPos.xz * 3.1 + 0.4).rg - 0.5;
  gPert = vec3(-(gG.x + 0.6 * gG2.x), 0.0, -(gG.y + 0.6 * gG2.y)) * gW.y;
}

gGreen = clamp(max(gBaked, gFlat * (0.6 + 0.7 * gCoarse) * (1.0 - gSand)), 0.0, 1.0);
vec3 gGrass = mix(vec3(0.060, 0.140, 0.022), vec3(0.150, 0.250, 0.040), gCoarse);
vec3 gDirt = mix(vec3(0.110, 0.070, 0.035), vec3(0.210, 0.140, 0.075), gMid);
vec3 gRock = mix(vec3(0.100, 0.095, 0.090), vec3(0.230, 0.210, 0.190), gFine);
vec3 gTarget = mix(gDirt, gGrass, gGreen);
gTarget *= 0.85 + 0.3 * gCoarse;
gTarget = mix(gTarget, gRock, smoothstep(0.30, 0.55, gSlope));
// Forest floor: dark needle-and-earth litter around trunks, and a cooler shade under crowns.
vec2 gTree = texture2D(uTreeMask, (vWPos.xz - uTreeMaskRect.xy) * uTreeMaskRect.zw).rg;
vec3 gLitter = mix(vec3(0.050, 0.034, 0.018), vec3(0.105, 0.072, 0.040), gMid);
gTarget = mix(gTarget, gLitter, gTree.r * 0.8 * (1.0 - gWater));
gTarget *= 1.0 - 0.28 * gTree.g;
vec3 gMixed = mix(gBase, gTarget * clamp(gLum / 0.08, 0.85, 1.25), 0.88 * (1.0 - gWater) * (1.0 - 0.6 * gSand));
float gDetail = (0.62 + 0.76 * gFine) * (0.92 + 0.16 * gMicro);
vec3 gLand = gMixed * mix(1.0, gDetail, gNear * (1.0 - gWater));

// Clear water: the painted blue only says where water is. When the ground has a see-through surface (uSeeThrough 1), the
// sandy bed is a separate mesh below it, and this is a light blue film over it: thin in the shallows, denser further out,
// with ripples that the sky and sun reflect in. Without it the bed is painted on here instead.
float gDepth = smoothstep(0.08, 0.42, gBase.b - max(gBase.r, gBase.g)) * (0.5 + 0.5 * gCoarse);
vec2 gFlow = vec2(uTime * 0.035, uTime * 0.02);
vec3 gWaterColor;
float gWaterAlpha = 1.0;
if (uSeeThrough > 0.5) {
  gWaterColor = mix(vec3(0.13, 0.36, 0.44), vec3(0.03, 0.16, 0.25), gDepth);
  gWaterAlpha = mix(0.16, 0.6, gDepth);
} else {
  vec3 gBed = mix(vec3(0.20, 0.17, 0.11), vec3(0.34, 0.29, 0.20), gMid);
  if (uWaterSimple < 0.5) {
    float gCaustic = texture2D(uNoise, gP * 0.55 + gFlow).g * texture2D(uNoise, gP * 0.71 - gFlow.yx * 1.3 + 0.3).g;
    gBed *= 0.92 + 0.5 * smoothstep(0.14, 0.36, gCaustic);
  }
  gWaterColor = mix(gBed * vec3(0.045, 0.2, 0.3) * 3.4, vec3(0.01, 0.07, 0.14), gDepth * 0.9);
}
if (uWaterSimple < 0.5) {
  vec2 gR1 = texture2D(uGrad, gP * 0.33 + gFlow * 1.5).rg - 0.5;
  vec2 gR2 = texture2D(uGrad, gP * 0.87 - gFlow.yx * 2.4).rg - 0.5;
  gRipple = vec3(gR1.x + 0.6 * gR2.x, 0.0, gR1.y + 0.6 * gR2.y);
  // Foam: a bright wavering line right at the shore, and lines of foam that wash in over the shallows.
  float gShallow01 = smoothstep(0.08, 0.42, gBase.b - max(gBase.r, gBase.g));
  float gFoamNoise = texture2D(uNoise, gP * 0.9 + vec2(uTime * 0.02, -uTime * 0.015)).g;
  float gWash = 0.5 + 0.5 * sin(gShallow01 * 26.0 - uTime * 1.3 + gFoamNoise * 6.0);
  float gShore = 1.0 - smoothstep(0.0, 0.16, gShallow01);
  float gEdgeLine = (1.0 - smoothstep(0.0, 0.05, gShallow01)) * smoothstep(0.42, 0.7, gFoamNoise + 0.2) * 0.25;
  gFoam = clamp(gShore * smoothstep(0.6, 0.95, gWash * 0.7 + gFoamNoise * 0.5) * 0.18 + gEdgeLine, 0.0, 1.0) * gWater;
  gWaterColor = mix(gWaterColor, vec3(0.78, 0.86, 0.88), gFoam * 0.45);
  gWaterAlpha = mix(gWaterAlpha, 1.0, gFoam * 0.8);
}
diffuseColor.rgb = mix(gLand, gWaterColor, gWater);
diffuseColor.rgb *= cloudShadow(gP, uTime, uNoise);
diffuseColor.a *= mix(1.0, gWaterAlpha, gWater);
// With the sea plane (uSeaOn 1), the painted water at sea level is left to it: the sea surface is the plane, the bed shows
// below it, and blue paint just above sea level (the painted shore fade) shows the sand of the bed, as a beach would.
// The ground fades out over the painted shore instead of stopping at a hard line.
float gToSea = 0.0;
if (uSeaOn > 0.5 && vWPos.y < uSeaLevel + ${SEA_SHORE_M.toFixed(2)}) {
  gToSea = smoothstep(0.3, 0.9, gWater);
  if (gToSea > 0.98) discard;
  diffuseColor.a *= 1.0 - gToSea;
}
`;

const GROUND_ROUGHNESS = /* glsl */ `
roughnessFactor = mix(0.94, mix(0.05, 0.65, gFoam), gWater);
`;

const GROUND_NORMAL = /* glsl */ `
vec3 gWN = normalize(gN + gPert * gNear * (1.0 - gWater) * 1.4 + gRipple * gWater * 0.55);
normal = normalize((viewMatrix * vec4(gWN, 0.0)).xyz);
// Water reflects more the flatter it is seen: at a glancing angle the surface turns into a mirror and hides the bed.
float gFacing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
diffuseColor.a = mix(diffuseColor.a, 1.0, gWater * uSeeThrough * (1.0 - gToSea) * pow(1.0 - gFacing, 3.0) * 0.85);
`;

/**
 * Adds fine ground detail, natural grass/dirt/rock mixing, and glossy water on top of the baked ground colour.
 * `waterSimple` is 0 for the full water and 1 for the cheaper one (no light patterns, ripples or foam).
 * The shader reads it every frame, so changing its value needs no recompile.
 */
export function enhanceGround(
  material: MeshStandardMaterial,
  inputs: TerrainShaderInputs,
  waterSimple: IUniform<number>,
  seeThrough: IUniform<number> = { value: 0 },
  seaOn: IUniform<number> = { value: 0 },
): void {
  material.metalness = 0;
  material.roughness = 0.94;
  material.onBeforeCompile = (shader): void => {
    bindInputs(shader, inputs);
    shader.uniforms['uWaterSimple'] = waterSimple;
    shader.uniforms['uSeeThrough'] = seeThrough;
    shader.uniforms['uSeaOn'] = seaOn;
    shader.uniforms['uSeaLevel'] = { value: SEA_LEVEL_M };
    patchVertex(shader, '');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYINGS_FRAGMENT}\n${GROUND_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${GROUND_COLOR}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${GROUND_ROUGHNESS}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${GROUND_NORMAL}`);
  };
  material.customProgramCacheKey = (): string => 'ground-detail-8';
  material.needsUpdate = true;
}

/** The water rule of the ground shader, for a linear colour `c` at world point `p` with upward normal part `ny`: 1 in water, 0 on land. */
const WATER_RULE_GLSL = /* glsl */ `
float groundWater(vec3 c, vec3 p, float ny) {
  return smoothstep(-0.01, 0.06, c.b - max(c.r, c.g)) * (1.0 - smoothstep(${SEA_FULL_M.toFixed(1)}, ${SEA_NONE_M.toFixed(1)}, p.y))
    * smoothstep(${WATER_FLAT_FROM.toFixed(2)}, ${WATER_FLAT_FULL.toFixed(2)}, ny);
}
`;

/**
 * What the ground draws into the sun's shadow map: the ground without its water, so the see-through surface does not
 * throw a shadow on the bed and the wading legs under it. `map` is the ground colour picture (where the water is painted).
 */
export function createGroundShadowMaterial(map: Texture | null): MeshDepthMaterial {
  // Packed like three's own shadow depth material, which this replaces for the ground.
  const material = new MeshDepthMaterial({ map });
  material.onBeforeCompile = (shader): void => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    // The face normal from the screen-space change of the world point: enough to tell flat water from a slope.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWP;\n${WATER_RULE_GLSL}`)
      .replace(
        '#include <map_fragment>',
        '#include <map_fragment>\nif (groundWater(diffuseColor.rgb, vWP, abs(normalize(cross(dFdx(vWP), dFdy(vWP))).y)) > 0.5) discard;',
      );
  };
  material.customProgramCacheKey = (): string => 'ground-shadow-2';
  return material;
}

const BED_VERTEX = /* glsl */ `
attribute float aDepth;
varying float vDepth;
`;

const BED_COLOR = /* glsl */ `
vec2 bP = vWPos.xz;
float bBroad = texture2D(uNoise, bP * 0.07).b;
float bFine = texture2D(uNoise, bP * 0.53 + 0.2).r;
float bGrit = texture2D(uNoise, bP * 2.3 + 0.7).g;
vec3 bSand = mix(vec3(0.24, 0.20, 0.13), vec3(0.40, 0.34, 0.23), bBroad * 0.65 + bFine * 0.35);
bSand *= 0.86 + 0.28 * bGrit;
// Darker, weedy patches further out.
bSand = mix(bSand, vec3(0.09, 0.11, 0.06), smoothstep(0.62, 0.85, bBroad) * smoothstep(0.3, 0.8, vDepth) * 0.6);
// Water takes the red out of the light first: the deeper the bed, the bluer and darker it looks from above.
vec3 bAbsorb = mix(vec3(1.0), vec3(0.38, 0.66, 0.74), smoothstep(0.0, 1.1, vDepth));
vec3 bColor = bSand * bAbsorb;
if (uWaterSimple < 0.5) {
  // Light patterns that the moving surface focuses on the bed.
  vec2 bFlow = vec2(uTime * 0.035, uTime * 0.02);
  float bCaustic = texture2D(uNoise, bP * 0.55 + bFlow).g * texture2D(uNoise, bP * 0.71 - bFlow.yx * 1.3 + 0.3).g;
  bColor *= 1.0 + 0.85 * smoothstep(0.14, 0.36, bCaustic) * smoothstep(0.02, 0.3, vDepth);
}
diffuseColor.rgb = bColor * cloudShadow(bP, uTime, uNoise);
`;

/**
 * The sandy bed under the see-through water (geometry from `buildWaterBedGeometry`, which supplies `aDepth`). Pushed back a
 * little in depth, so at the shore, where bed and surface meet, the surface always wins.
 */
export function createWaterBedMaterial(inputs: TerrainShaderInputs, waterSimple: IUniform<number>): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 });
  material.name = 'WaterBed';
  material.onBeforeCompile = (shader): void => {
    bindInputs(shader, inputs);
    shader.uniforms['uWaterSimple'] = waterSimple;
    patchVertex(shader, 'vDepth = aDepth;');
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${BED_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYINGS_FRAGMENT}\nvarying float vDepth;\nuniform float uWaterSimple;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${BED_COLOR}`);
  };
  material.customProgramCacheKey = (): string => 'water-bed-1';
  return material;
}

/** What the sea surface reads besides the shared shader inputs. */
export interface SeaInputs {
  /** The water pack's water picture (2:1), or null for a plain colour. */
  readonly color: Texture | null;
  /** The water pack's noise picture; its green channel varies the gloss. Null for an even gloss. */
  readonly roughness: Texture | null;
}

const SEA_PARS = /* glsl */ `
uniform sampler2D uSeaColor;
uniform sampler2D uSeaRough;
uniform float uSeaColorOn;
uniform float uSeaRoughOn;
uniform float uWaterSimple;
`;

const SEA_COLOR = /* glsl */ `
vec2 sP = vWPos.xz;
vec2 sFlow = vec2(uTime * 0.035, uTime * 0.02);
// A calm, mostly flat sea colour. The pack's picture only gives a faint moving tint over this base, so no hard diagonal streaks.
vec3 sBase = vec3(0.05, 0.24, 0.36);
vec3 sColor = sBase;
float sGloss = 0.5;
if (uSeaColorOn > 0.5) {
  // Two layers of the water picture at clearly different sizes and crossing angles, with the texture already very large
  // (one tile ~28 by 14 m) and softly low in contrast, so the pattern reads as gentle shimmer rather than lines.
  vec3 sA = texture2D(uSeaColor, sP * vec2(0.036, 0.072) + sFlow * 0.4).rgb;
  vec3 sB = sA;
  if (uWaterSimple < 0.5) sB = texture2D(uSeaColor, mat2(0.7, -0.72, 0.72, 0.7) * sP * vec2(0.019, 0.038) - sFlow.yx * 0.3 + 0.37).rgb;
  // Flatten each layer toward its own average, then keep only a little of the pattern over the base colour.
  vec3 sTex = mix(sA, sB, 0.5);
  float sTexLuma = dot(sTex, vec3(0.299, 0.587, 0.114));
  sTex = mix(vec3(sTexLuma), sTex, 0.6);
  sColor = mix(sBase, sBase * (0.82 + 0.5 * sTexLuma), 0.7);
}
if (uSeaRoughOn > 0.5) sGloss = mix(0.5, texture2D(uSeaRough, sP * 0.03 + sFlow * 0.25).g, 0.6);
// The top of the slab is the surface; its sides (at the edge of the map) are the water seen through a wall of the box.
float sTop = smoothstep(0.5, 0.9, abs(normalize(vWNormal).y));
// A little lighter and greener on top over the island's shallows, a deeper blue through the sides.
sColor = mix(sColor * vec3(0.45, 0.65, 0.8), mix(sColor, vec3(0.16, 0.46, 0.52), 0.25), sTop);
diffuseColor.rgb = sColor * (sTop > 0.5 ? cloudShadow(sP, uTime, uNoise) : 1.0);
// See-through over the bed; denser through the sides, where there is far more water to look through.
diffuseColor.a = mix(0.8, 0.42, sTop);
`;

const SEA_ROUGHNESS = /* glsl */ `
roughnessFactor = mix(0.03, 0.16, sGloss);
`;

const SEA_NORMAL = /* glsl */ `
vec3 sRipple = vec3(0.0);
if (uWaterSimple < 0.5) {
  // Gentle, large, slow ripples so the surface shimmers without the busy streaks of the ground's fast water.
  vec2 sR1 = texture2D(uGrad, sP * 0.14 + sFlow * 0.8).rg - 0.5;
  vec2 sR2 = texture2D(uGrad, sP * 0.37 - sFlow.yx * 1.1).rg - 0.5;
  sRipple = vec3(sR1.x + 0.5 * sR2.x, 0.0, sR1.y + 0.5 * sR2.y);
}
vec3 sFace = normalize(vWNormal);
if (sTop > 0.5) sFace = normalize(vec3(0.0, 1.0, 0.0) + sRipple * 0.28);
normal = normalize((viewMatrix * vec4(sFace, 0.0)).xyz);
// Facing the camera whichever side of a wall is seen.
if (dot(normal, normalize(vViewPosition)) < 0.0) normal = -normal;
// More mirror the flatter it is seen, as on the ground's water.
float sFacing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
diffuseColor.a = mix(diffuseColor.a, 1.0, pow(1.0 - sFacing, 3.0) * 0.85 * sTop);
`;

/**
 * The sea: the water pack's slab, drawn with the pack's water picture and ripples that the sky and sun reflect in. Its top is
 * see-through over the island (the bed is drawn under it); its sides are a denser blue. Both faces are drawn, since the
 * pack's model is two-sided. Pushed back a little in depth, so the beach at sea level and the water rings on the surface
 * are drawn over it.
 */
export function createSeaMaterial(inputs: TerrainShaderInputs, sea: SeaInputs, waterSimple: IUniform<number>): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    roughness: 0.08,
    metalness: 0,
    transparent: true,
    side: DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  material.name = 'Sea';
  material.onBeforeCompile = (shader): void => {
    bindInputs(shader, inputs);
    shader.uniforms['uWaterSimple'] = waterSimple;
    shader.uniforms['uSeaColor'] = { value: sea.color };
    shader.uniforms['uSeaRough'] = { value: sea.roughness };
    shader.uniforms['uSeaColorOn'] = { value: sea.color === null ? 0 : 1 };
    shader.uniforms['uSeaRoughOn'] = { value: sea.roughness === null ? 0 : 1 };
    patchVertex(shader, '');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYINGS_FRAGMENT}\n${SEA_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${SEA_COLOR}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${SEA_ROUGHNESS}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${SEA_NORMAL}`);
  };
  material.customProgramCacheKey = (): string => 'sea-3';
  return material;
}

const ROCK_COLOR = /* glsl */ `
vec3 rN = normalize(vWNormal);
float rBroad = texture2D(uNoise, vWPos.xz * 0.05).b;
float rMoss = smoothstep(0.55, 0.9, rN.y) * smoothstep(0.35, 0.7, rBroad);
float rDust = smoothstep(0.0, 0.5, 1.0 - rN.y) * 0.0;
vec3 rBase = diffuseColor.rgb * 0.95;
float rGrey = dot(rBase, vec3(0.299, 0.587, 0.114));
rBase = mix(vec3(rGrey), rBase, 0.8);
diffuseColor.rgb = mix(rBase, vec3(0.045, 0.085, 0.02) * (0.6 + rGrey * 2.0), rMoss * 0.5);
diffuseColor.rgb *= cloudShadow(vWPos.xz, uTime, uNoise);
`;

/** Tones down over-bright rock, makes it matte, and lets a little moss grow on top faces so it sits in the landscape. */
export function enhanceRock(material: MeshStandardMaterial, inputs: TerrainShaderInputs): void {
  material.metalness = 0.02;
  material.roughness = 0.93;
  material.onBeforeCompile = (shader): void => {
    bindInputs(shader, inputs);
    patchVertex(shader, '');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYINGS_FRAGMENT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${ROCK_COLOR}`);
  };
  material.customProgramCacheKey = (): string => 'rock-detail-2';
  material.needsUpdate = true;
}

const LEAF_WIND = /* glsl */ `
{
  vec3 wp0 = (modelMatrix * vec4(transformed, 1.0)).xyz;
  float ph = wp0.x * 0.31 + wp0.z * 0.23;
  vec3 sway = vec3(
    sin(uTime * 1.25 + ph) * 0.55 + sin(uTime * 2.9 + ph * 2.3) * 0.25,
    sin(uTime * 1.7 + ph * 1.7) * 0.10,
    cos(uTime * 1.05 + ph * 1.1) * 0.45 + sin(uTime * 3.3 + ph * 3.1) * 0.20
  ) * 0.07;
  transformed += transpose(mat3(modelMatrix)) * sway;
}
`;

const LEAF_COLOR = /* glsl */ `
float lA = texture2D(uNoise, vWPos.xz * 0.021).b;
float lB = texture2D(uNoise, vWPos.xz * 0.083 + 0.5).g;
vec3 lWarm = vec3(1.18, 1.08, 0.78);
vec3 lCool = vec3(0.80, 0.98, 0.84);
vec3 lTint = mix(lCool, lWarm, smoothstep(0.30, 0.75, lA * 0.7 + lB * 0.5));
diffuseColor.rgb *= lTint * (0.92 + 0.2 * lB);
// The leaf pictures fade out through a pale halo. Pull the faded rim toward dark leaf green so it does not show as a light outline.
float lSolid = smoothstep(0.5, 0.98, diffuseColor.a);
diffuseColor.rgb = mix(vec3(0.035, 0.07, 0.015), diffuseColor.rgb, lSolid);
// Far away the picture shrinks and its thin leaves vanish. Thicken them a little with distance so the crown keeps its body.
diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + 0.7 * smoothstep(20.0, 140.0, length(vViewPosition))));
`;

// Sunlight shining through leaves: bright, warm leaves when looking toward the sun.
const LEAF_GLOW = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
{
  vec3 lViewDir = -normalize(vViewPosition);
  float lGlow = pow(clamp(dot(lViewDir, directionalLights[0].direction), 0.0, 1.0), 5.0);
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.9, 0.5) * directionalLights[0].color * lGlow * 0.3;
}
#endif
`;

const FRONT_FACING_NORMAL = ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0');

/**
 * Foliage: matte material. Each tree has its own tint and a soft crown shade (set per vertex by `prepareTrees`),
 * leaves glow when the sun is behind them, the pale picture rim is hidden, and the crown sways a little.
 * Both sides of a card are lit alike, since the crown normals already point outward.
 */
export function enhanceLeaves(material: MeshStandardMaterial, inputs: TerrainShaderInputs): void {
  material.metalness = 0;
  material.roughness = 0.82;
  material.color.multiplyScalar(1.55);
  material.side = DoubleSide;
  material.alphaToCoverage = true;
  material.vertexColors = true;
  material.onBeforeCompile = (shader): void => {
    bindInputs(shader, inputs);
    patchVertex(shader, '', LEAF_WIND);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYINGS_FRAGMENT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${LEAF_COLOR}`)
      .replace('#include <normal_fragment_begin>', FRONT_FACING_NORMAL)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${LEAF_GLOW}`);
  };
  material.customProgramCacheKey = (): string => 'leaf-detail-2';
  material.needsUpdate = true;
}

const BARK_COLOR = /* glsl */ `
float bBase = 1.0 - smoothstep(0.0, 2.8, vTH);
float bGrain = texture2D(uNoise, vec2(vWPos.x * 2.3 + vWPos.z * 1.7, vWPos.y * 1.1)).g;
float bMoss = bBase * smoothstep(0.3, 0.7, bGrain);
diffuseColor.rgb *= mix(1.0, 0.7, bBase * 0.8);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.085, 0.02) * (0.6 + 2.0 * dot(diffuseColor.rgb, vec3(0.33))), bMoss * 0.55);
`;

/**
 * Bark was authored with metal in it, which turns trunks dark and glossy, and with colour only. This makes it matte,
 * gives it relief from the supplied normal map, and darkens and mosses the base so the trunk sits in the ground.
 */
export function enhanceBark(material: MeshStandardMaterial, inputs: TerrainShaderInputs, normalMap: Texture | undefined): void {
  material.metalness = 0;
  material.roughness = 0.92;
  if (normalMap !== undefined) {
    material.normalMap = normalMap;
    material.normalScale.set(1.2, 1.2);
  }
  material.onBeforeCompile = (shader): void => {
    bindInputs(shader, inputs);
    patchVertex(shader, 'vTH = aTrunkHeight;');
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aTrunkHeight;\nvarying float vTH;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${WORLD_VARYINGS_FRAGMENT}\nvarying float vTH;`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${BARK_COLOR}`);
  };
  material.customProgramCacheKey = (): string => 'bark-detail-1';
  material.needsUpdate = true;
}

export function isStandardMaterial(material: Material): material is MeshStandardMaterial {
  return (material as MeshStandardMaterial).isMeshStandardMaterial === true;
}
