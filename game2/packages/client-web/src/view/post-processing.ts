import { HalfFloatType, ShaderMaterial, Vector2, WebGLRenderTarget } from 'three';
import type { Camera, Scene, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** high: glow, colour grade and vignette. low: colour grade and vignette only. off: the plain picture. */
export type PostQuality = 'high' | 'low' | 'off';

export interface PostProcessing {
  readonly quality: PostQuality;
  /** Draws the world (not the weapon) with the current quality. */
  render(): void;
  resize(width: number, height: number): void;
  /** Goes to the next quality and returns it. */
  cycleQuality(): PostQuality;
  dispose(): void;
}

const ORDER: readonly PostQuality[] = ['high', 'low', 'off'];

/** Warm highlights, cool shadows, a gentle contrast curve and a faint vignette. Works on the finished picture. */
const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null }, uVignette: { value: 0.2 }, uGrade: { value: 1 } },
  vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uVignette;
uniform float uGrade;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tDiffuse, vUv);
  float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 tint = mix(vec3(0.94, 0.985, 1.07), vec3(1.07, 1.01, 0.93), smoothstep(0.15, 0.75, l));
  vec3 graded = c.rgb * tint;
  graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.28);
  c.rgb = mix(c.rgb, graded, uGrade);
  vec2 d = (vUv - 0.5) * vec2(1.0, 0.92);
  float v = smoothstep(0.30, 0.78, length(d));
  c.rgb *= 1.0 - uVignette * v;
  gl_FragColor = vec4(c.rgb, 1.0);
}`,
};

/**
 * Draws the world through glow, tone mapping and colour grading. The weapon is drawn by the caller afterwards, on top,
 * so it stays crisp and is never covered by the glow.
 */
export function createPostProcessing(renderer: WebGLRenderer, scene: Scene, camera: Camera, width: number, height: number): PostProcessing {
  const pixelRatio = renderer.getPixelRatio();
  // Half-float colour keeps sun and sky brighter than white until the glow and tone mapping have used them. Four samples keep edges smooth.
  const target = new WebGLRenderTarget(width * pixelRatio, height * pixelRatio, { type: HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);
  const bloom = new UnrealBloomPass(new Vector2(width, height), 0.2, 0.55, 0.92);
  const output = new OutputPass();
  const grade = new ShaderPass(new ShaderMaterial(GRADE_SHADER));
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(output);
  composer.addPass(grade);

  let quality: PostQuality = 'high';
  return {
    get quality(): PostQuality {
      return quality;
    },
    render(): void {
      if (quality === 'off') {
        renderer.clear();
        renderer.render(scene, camera);
        return;
      }
      composer.render();
    },
    resize(newWidth, newHeight): void {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(newWidth, newHeight);
    },
    cycleQuality(): PostQuality {
      quality = ORDER[(ORDER.indexOf(quality) + 1) % ORDER.length] ?? 'high';
      bloom.enabled = quality === 'high';
      return quality;
    },
    dispose(): void {
      composer.dispose();
      bloom.dispose();
      output.dispose();
      grade.dispose();
      target.dispose();
    },
  };
}
