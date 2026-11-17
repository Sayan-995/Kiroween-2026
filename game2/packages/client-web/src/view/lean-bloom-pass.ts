import { AdditiveBlending, Color, HalfFloatType, ShaderMaterial, UniformsUtils, Vector2, WebGLRenderTarget } from 'three';
import type { WebGLRenderer } from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import { LuminosityHighPassShader } from 'three/addons/shaders/LuminosityHighPassShader.js';

/**
 * Blur kernel sizes, one per level. They are those of levels 2 to 5 of the stock glow pass (3, 5, 7, 9, 11 for levels 1 to 5), and the
 * levels are the same sizes (quarter, eighth, sixteenth, thirty-second of the buffer), so each covers the same area of the screen.
 */
const KERNELS: readonly number[] = [5, 7, 9, 11];
/** Weights of the same four levels in the stock pass (1.0, 0.8, 0.6, 0.4, 0.2 with the pass's own radius mix, here for radius 0.55). */
const LEVEL_WEIGHTS: readonly number[] = [0.58, 0.6, 0.62, 0.64];
/** The stock pass also adds a tight level (weight 0.56 of a total of 3.0). Raising the strength by 3.0 / 2.44 keeps the total glow. */
const ENERGY_COMPENSATION = 3 / 2.44;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** Sets one uniform of a material built in this file. */
function setUniform(material: ShaderMaterial, name: string, value: unknown): void {
  const uniform = material.uniforms[name];
  if (uniform !== undefined) uniform.value = value;
}

function blurMaterial(kernelRadius: number): ShaderMaterial {
  // Same weights as the stock pass: sigma equals the kernel size, taps 0 to size - 1, scaled so they add up to 1.
  const sigma = kernelRadius;
  const raw: number[] = [];
  for (let i = 0; i < kernelRadius; i += 1) raw.push((0.39894 * Math.exp((-0.5 * i * i) / (sigma * sigma))) / sigma);
  const total = (raw[0] ?? 0) + 2 * raw.slice(1).reduce((a, b) => a + b, 0);
  const coefficients = raw.map((value) => value / total);
  // Adjacent taps are merged into single linear fetches.
  const offsets: number[] = [];
  const weights: number[] = [];
  for (let i = 1; i < kernelRadius; i += 2) {
    const wa = coefficients[i] ?? 0;
    const wb = coefficients[i + 1] ?? 0;
    const w = wa + wb;
    offsets.push((i * wa + (i + 1) * wb) / w);
    weights.push(w);
  }
  return new ShaderMaterial({
    defines: { KERNEL_PAIRS: offsets.length },
    uniforms: {
      colorTexture: { value: null },
      invSize: { value: new Vector2(0.5, 0.5) },
      direction: { value: new Vector2(1, 0) },
      centerWeight: { value: coefficients[0] ?? 0 },
      gaussianOffsets: { value: offsets },
      gaussianWeights: { value: weights },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
#include <common>
varying vec2 vUv;
uniform sampler2D colorTexture;
uniform vec2 invSize;
uniform vec2 direction;
uniform float centerWeight;
uniform float gaussianOffsets[KERNEL_PAIRS];
uniform float gaussianWeights[KERNEL_PAIRS];
void main() {
  vec3 sum = texture2D(colorTexture, vUv).rgb * centerWeight;
  for (int i = 0; i < KERNEL_PAIRS; i++) {
    vec2 o = direction * invSize * gaussianOffsets[i];
    sum += (texture2D(colorTexture, vUv + o).rgb + texture2D(colorTexture, vUv - o).rgb) * gaussianWeights[i];
  }
  gl_FragColor = vec4(sum, 1.0);
}`,
  });
}

function compositeMaterial(strength: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      blur1: { value: null },
      blur2: { value: null },
      blur3: { value: null },
      blur4: { value: null },
      weights: { value: new Vector2(0, 0) },
      weights2: { value: new Vector2(0, 0) },
      strength: { value: strength },
    },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
varying vec2 vUv;
uniform sampler2D blur1;
uniform sampler2D blur2;
uniform sampler2D blur3;
uniform sampler2D blur4;
uniform vec2 weights;
uniform vec2 weights2;
uniform float strength;
void main() {
  vec3 bloom = strength * (
    weights.x * texture2D(blur1, vUv).rgb + weights.y * texture2D(blur2, vUv).rgb +
    weights2.x * texture2D(blur3, vUv).rgb + weights2.y * texture2D(blur4, vUv).rgb);
  gl_FragColor = vec4(bloom, max(bloom.r, max(bloom.g, bloom.b)));
}`,
  });
}

/**
 * Glow with fewer steps than the stock three.js pass: bright areas are found at half size, then four blur levels (quarter size
 * and smaller) instead of five (half size and smaller), and the final mix is one pass at quarter size that reads all four levels.
 * Blur steps: 8 starting at quarter size, against 10 starting at half size. The look stays close: same threshold, same kernels and
 * weights for the four wide levels; the tight half-size level (weight 0.56 of 3.0) is dropped and its energy spread over the others.
 */
export class LeanBloomPass extends Pass {
  strength: number;
  threshold: number;
  private readonly bright: WebGLRenderTarget;
  private readonly horizontal: WebGLRenderTarget[] = [];
  private readonly vertical: WebGLRenderTarget[] = [];
  private readonly highPassUniforms: typeof LuminosityHighPassShader.uniforms;
  private readonly highPass: ShaderMaterial;
  private readonly blurs: ShaderMaterial[] = KERNELS.map(blurMaterial);
  private readonly composite: ShaderMaterial;
  private readonly blend: ShaderMaterial;
  private readonly directionX = new Vector2(1, 0);
  private readonly directionY = new Vector2(0, 1);
  private readonly quad = new FullScreenQuad();
  private readonly oldClearColor = new Color();

  constructor(resolution: Vector2, strength: number, threshold: number) {
    super();
    this.strength = strength;
    this.threshold = threshold;
    this.needsSwap = false;
    const make = (): WebGLRenderTarget => {
      const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false });
      target.texture.generateMipmaps = false;
      return target;
    };
    this.bright = make();
    for (let i = 0; i < KERNELS.length; i += 1) {
      this.horizontal.push(make());
      this.vertical.push(make());
    }
    this.highPassUniforms = UniformsUtils.clone(LuminosityHighPassShader.uniforms);
    this.highPassUniforms['smoothWidth'].value = 0.01;
    this.highPass = new ShaderMaterial({
      uniforms: this.highPassUniforms,
      vertexShader: LuminosityHighPassShader.vertexShader,
      fragmentShader: LuminosityHighPassShader.fragmentShader,
    });
    this.composite = compositeMaterial(strength);
    const w = LEVEL_WEIGHTS;
    (this.composite.uniforms['weights']?.value as Vector2).set(w[0] ?? 0, w[1] ?? 0);
    (this.composite.uniforms['weights2']?.value as Vector2).set(w[2] ?? 0, w[3] ?? 0);
    this.blend = new ShaderMaterial({
      uniforms: UniformsUtils.clone(CopyShader.uniforms),
      vertexShader: CopyShader.vertexShader,
      fragmentShader: CopyShader.fragmentShader,
      premultipliedAlpha: true,
      blending: AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    });
    this.setSize(resolution.x, resolution.y);
  }

  override setSize(width: number, height: number): void {
    this.bright.setSize(Math.max(1, Math.round(width / 2)), Math.max(1, Math.round(height / 2)));
    let x = Math.max(1, Math.round(width / 4));
    let y = Math.max(1, Math.round(height / 4));
    for (let i = 0; i < KERNELS.length; i += 1) {
      this.horizontal[i]?.setSize(x, y);
      this.vertical[i]?.setSize(x, y);
      const invSize = this.blurs[i]?.uniforms['invSize']?.value as Vector2 | undefined;
      invSize?.set(1 / x, 1 / y);
      x = Math.max(1, Math.round(x / 2));
      y = Math.max(1, Math.round(y / 2));
    }
  }

  override render(renderer: WebGLRenderer, _writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget): void {
    renderer.getClearColor(this.oldClearColor);
    const oldClearAlpha = renderer.getClearAlpha();
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(0x000000, 0);

    // Bright areas, at half size.
    this.highPassUniforms['tDiffuse'].value = readBuffer.texture;
    this.highPassUniforms['luminosityThreshold'].value = this.threshold;
    this.draw(renderer, this.highPass, this.bright);

    // Blur each level; the next level reads the previous result and is half its size.
    let input = this.bright;
    for (let i = 0; i < KERNELS.length; i += 1) {
      const material = this.blurs[i];
      const horizontal = this.horizontal[i];
      const vertical = this.vertical[i];
      if (material === undefined || horizontal === undefined || vertical === undefined) continue;
      setUniform(material, 'colorTexture', input.texture);
      setUniform(material, 'direction', this.directionX);
      this.draw(renderer, material, horizontal);
      setUniform(material, 'colorTexture', horizontal.texture);
      setUniform(material, 'direction', this.directionY);
      this.draw(renderer, material, vertical);
      input = vertical;
    }

    // One mix of all levels, reusing the first horizontal buffer, then added over the picture.
    setUniform(this.composite, 'strength', this.strength * ENERGY_COMPENSATION);
    const [v1, v2, v3, v4] = this.vertical;
    setUniform(this.composite, 'blur1', v1?.texture ?? null);
    setUniform(this.composite, 'blur2', v2?.texture ?? null);
    setUniform(this.composite, 'blur3', v3?.texture ?? null);
    setUniform(this.composite, 'blur4', v4?.texture ?? null);
    const mixed = this.horizontal[0];
    if (mixed !== undefined) {
      this.draw(renderer, this.composite, mixed);
      setUniform(this.blend, 'tDiffuse', mixed.texture);
      this.draw(renderer, this.blend, this.renderToScreen ? null : readBuffer);
    }

    renderer.setClearColor(this.oldClearColor, oldClearAlpha);
    renderer.autoClear = oldAutoClear;
  }

  private draw(renderer: WebGLRenderer, material: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    // The additive blend keeps what is already in the picture.
    if (material !== this.blend) renderer.clear();
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.bright.dispose();
    for (const target of [...this.horizontal, ...this.vertical]) target.dispose();
    for (const material of [...this.blurs, this.highPass, this.composite, this.blend]) material.dispose();
    this.quad.dispose();
  }
}
