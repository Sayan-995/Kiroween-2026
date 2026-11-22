import { ShaderChunk } from 'three';
import type { Vector3 } from 'three';

/** The fog pieces that three.js puts into every material that uses fog. */
const CHUNKS = ['fog_pars_vertex', 'fog_vertex', 'fog_pars_fragment', 'fog_fragment'] as const;
type ChunkName = (typeof CHUNKS)[number];

/**
 * Replaces the plain even fog with a haze that is thicker and bluer in low ground and valleys, thinner on the heights,
 * and glows warm when looking toward the sun. It is the same exponential fog, with its density changed by height.
 * Changes the shared shader pieces, so it must be installed before materials are first drawn.
 * Returns a function that puts the original pieces back.
 */
export function installHaze(sunDirection: Vector3): () => void {
  const originals = {} as Record<ChunkName, string>;
  for (const name of CHUNKS) originals[name] = ShaderChunk[name];
  const sun = sunDirection.clone().normalize();

  ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogWorld;
#endif
`;
  ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogWorld = transpose(mat3(viewMatrix)) * mvPosition.xyz + cameraPosition;
#endif
`;
  ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogWorld;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif
`;
  ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    // 1 deep in the lowest valleys, fading to 0 higher up.
    float hazeLow = exp(-max(vFogWorld.y + 8.0, 0.0) * 0.04);
    float hazeDensity = fogDensity * (0.72 + 0.75 * hazeLow);
    float fogFactor = 1.0 - exp(-hazeDensity * hazeDensity * vFogDepth * vFogDepth);
    vec3 hazeView = normalize(vFogWorld - cameraPosition);
    float hazeSun = pow(max(dot(hazeView, vec3(${sun.x.toFixed(5)}, ${sun.y.toFixed(5)}, ${sun.z.toFixed(5)})), 0.0), 6.0);
    vec3 hazeColor = mix(fogColor, fogColor * vec3(0.80, 0.91, 1.10), hazeLow * 0.75);
    hazeColor += vec3(1.0, 0.80, 0.52) * hazeSun * 0.2;
    gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor, fogFactor);
  #else
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
  #endif
#endif
`;

  return (): void => {
    for (const name of CHUNKS) ShaderChunk[name] = originals[name];
  };
}
