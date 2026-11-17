/**
 * Cross-fade between tree levels without alpha sorting. Each instance carries one number, its fade. The fragment shader compares
 * it with a screen-space dither value and discards the fragment when the level does not own that pixel. The level that fades out
 * and the level that fades in use complementary tests, so every pixel is drawn by exactly one of them.
 *
 *   fade in (0, 1]    level fading out (or fully shown at 1): the pixel is drawn where dither < fade
 *   fade in [-1, 0)   level fading in: the pixel is drawn where dither >= -fade
 *
 * `keep` is the share of pixels the outgoing level keeps, so the incoming level gets the rest.
 */

/** Fade of a level that is fully shown. */
export const FADE_FULL = 1;

/** Fade value for the level that fades out when it keeps `keep` of the pixels. */
export function fadeOutValue(keep: number): number {
  return keep;
}

/** Fade value for the level that fades in when the outgoing level keeps `keep` of the pixels. */
export function fadeInValue(keep: number): number {
  return -keep;
}

/** The same test the fragment shader makes. `dither` is in [0, 1). */
export function fadeShows(fade: number, dither: number): boolean {
  return fade >= 0 ? dither < fade : dither >= -fade;
}

const VERTEX_PARS = /* glsl */ `
varying float vFade;
#ifdef USE_INSTANCING
  attribute float instanceFade;
#endif
`;

const VERTEX_BODY = /* glsl */ `
vFade = 1.0;
#ifdef USE_INSTANCING
  vFade = instanceFade;
#endif
`;

const FRAGMENT_PARS = /* glsl */ `
varying float vFade;
float fadeDither() {
  return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
}
`;

const FRAGMENT_BODY = /* glsl */ `
{
  float fadeNoise = fadeDither();
  if (vFade >= 0.0 ? fadeNoise >= vFade : fadeNoise < -vFade) discard;
}
`;

/** Adds the per-instance fade to the shader sources of a material. Safe to apply after the material's other patches. */
export function addFade(shader: { vertexShader: string; fragmentShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${FRAGMENT_BODY}`);
}
