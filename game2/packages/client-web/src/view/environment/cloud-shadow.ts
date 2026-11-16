/**
 * Soft shadows of clouds drifting over the ground. The same noise picture as the sky clouds, sampled at ground position and
 * scrolled in the same direction, so patches of light and shade move across the land. Needs a noise texture and the clock.
 */
export const CLOUD_SHADOW_GLSL = /* glsl */ `
float cloudShadow(vec2 xz, float t, sampler2D tex) {
  vec2 uv = xz * 0.0032 + vec2(t * 0.0042, t * 0.0016);
  float n = texture2D(tex, uv).g * 0.6 + texture2D(tex, uv * 2.7 + 0.3).r * 0.4;
  return 1.0 - 0.36 * smoothstep(0.50, 0.78, n);
}
`;
