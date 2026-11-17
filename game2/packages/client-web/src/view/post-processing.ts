import { HalfFloatType, Vector2, WebGLRenderTarget } from 'three';
import type { Camera, Scene, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputShader } from 'three/addons/shaders/OutputShader.js';
import { LeanBloomPass } from './lean-bloom-pass.js';

/** The F8 debug cycle. high: glow, colour grade and vignette. low: colour grade and vignette only. off: the plain picture. */
export type PostQuality = 'high' | 'low' | 'off';

export interface PostProcessing {
  readonly quality: PostQuality;
  /** Draws the world (not the weapon) with the current quality. */
  render(): void;
  resize(width: number, height: number): void;
  /** Fraction of the canvas size the world is drawn at (0.25 to 1). */
  readonly renderScale: number;
  /**
   * Draws the world at this fraction of the canvas size; the last pass scales the picture up to the screen.
   * The plain picture (`off`) is drawn straight to the canvas and always at full size.
   */
  setRenderScale(scale: number): void;
  /** Whether the quality preset allows glow. When false the glow pass is skipped whatever `quality` says. */
  readonly bloomAllowed: boolean;
  /** Turns glow on or off for the quality preset (live). The F8 cycle still applies on top. */
  setBloomAllowed(allowed: boolean): void;
  /** Goes to the next quality and returns it. */
  cycleQuality(): PostQuality;
  dispose(): void;
}

const ORDER: readonly PostQuality[] = ['high', 'low', 'off'];

const MIN_RENDER_SCALE = 0.25;

/** Keeps a render scale between 0.25 and 1. A value that is not a number gives full size. */
export function clampRenderScale(scale: number): number {
  return Number.isFinite(scale) ? Math.min(1, Math.max(MIN_RENDER_SCALE, scale)) : 1;
}

/**
 * Warm highlights, cool shadows, a gentle contrast curve and a faint vignette. It is added to the end of the output pass, so
 * tone mapping, colour space conversion and grading are one pass over the picture, and it works on the finished colour as before.
 */
const GRADE_UNIFORMS = 'uniform float uVignette;\nuniform float uGrade;\n';
const GRADE_CODE = `
  vec4 c = gl_FragColor;
  float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 tint = mix(vec3(0.94, 0.985, 1.07), vec3(1.07, 1.01, 0.93), smoothstep(0.15, 0.75, l));
  vec3 graded = c.rgb * tint;
  graded = mix(graded, graded * graded * (3.0 - 2.0 * graded), 0.28);
  c.rgb = mix(c.rgb, graded, uGrade);
  vec2 d = (vUv - 0.5) * vec2(1.0, 0.92);
  float v = smoothstep(0.30, 0.78, length(d));
  c.rgb *= 1.0 - uVignette * v;
  gl_FragColor = vec4(c.rgb, 1.0);
`;

/** The stock output pass (tone mapping and colour space) with the colour grade appended to its shader. */
export function createGradedOutputPass(): OutputPass {
  const pass = new OutputPass();
  const source = OutputShader.fragmentShader;
  const end = source.lastIndexOf('}');
  const withUniforms = source.replace('varying vec2 vUv;', `${GRADE_UNIFORMS}varying vec2 vUv;`);
  pass.material.fragmentShader = `${withUniforms.slice(0, end + GRADE_UNIFORMS.length)}${GRADE_CODE}}`;
  pass.uniforms['uVignette'] = { value: 0.2 };
  pass.uniforms['uGrade'] = { value: 1 };
  return pass;
}
/**
 * Draws the world through glow, tone mapping and colour grading. The weapon is drawn by the caller afterwards, on top,
 * so it stays crisp and is never covered by the glow.
 */
export function createPostProcessing(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  width: number,
  height: number,
  initialRenderScale = 1,
  initialBloomAllowed = true,
): PostProcessing {
  let renderScale = clampRenderScale(initialRenderScale);
  const pixelRatio = renderer.getPixelRatio() * renderScale;
  // Half-float colour keeps sun and sky brighter than white until the glow and tone mapping have used them. Four samples keep edges smooth.
  const target = new WebGLRenderTarget(width * pixelRatio, height * pixelRatio, { type: HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(width, height);
  const bloom = new LeanBloomPass(new Vector2(width * pixelRatio, height * pixelRatio), 0.2, 0.92);
  const output = createGradedOutputPass();
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(bloom);
  composer.addPass(output);

  let quality: PostQuality = 'high';
  let bloomAllowed = initialBloomAllowed;
  const applyBloom = (): void => {
    bloom.enabled = quality === 'high' && bloomAllowed;
  };
  applyBloom();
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
      composer.setPixelRatio(renderer.getPixelRatio() * renderScale);
      composer.setSize(newWidth, newHeight);
    },
    get renderScale(): number {
      return renderScale;
    },
    setRenderScale(scale): void {
      const next = clampRenderScale(scale);
      if (next === renderScale) return;
      renderScale = next;
      // Re-sizes every pass buffer at the stored canvas size.
      composer.setPixelRatio(renderer.getPixelRatio() * renderScale);
    },
    get bloomAllowed(): boolean {
      return bloomAllowed;
    },
    setBloomAllowed(allowed): void {
      bloomAllowed = allowed;
      applyBloom();
    },
    cycleQuality(): PostQuality {
      quality = ORDER[(ORDER.indexOf(quality) + 1) % ORDER.length] ?? 'high';
      applyBloom();
      return quality;
    },
    dispose(): void {
      composer.dispose();
      bloom.dispose();
      output.dispose();
      target.dispose();
    },
  };
}
