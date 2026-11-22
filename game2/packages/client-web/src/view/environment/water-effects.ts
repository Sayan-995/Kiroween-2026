import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
} from 'three';
import type { IUniform } from 'three';
import { createRng, mixSeed } from './rng.js';

export interface WaterEffects {
  readonly group: Group;
  /** A ring that spreads over the water surface. `radius` is where it ends, in metres. */
  ripple(x: number, y: number, z: number, radius: number, strength: number): void;
  /** Drops flying up with a ring beneath, for a bullet or a jump into water. `size` scales it: 1 for a bullet, more for a heavy body. */
  splash(x: number, y: number, z: number, size?: number): void;
  /** Height of the drawing area in pixels, so droplets keep their size on screen. */
  setViewHeight(pixels: number): void;
  dispose(): void;
}

const RING_COUNT = 24;
const RING_LIFE = 1.5;
const DROP_COUNT = 240;
const DROP_LIFE = 0.9;
const DROPS_PER_SPLASH = 16;
/** The most drops one splash takes from the pool, so a big one does not empty it. */
const MAX_DROPS_PER_SPLASH = 96;

const RING_VERTEX = /* glsl */ `
attribute vec3 aCenter;
attribute vec3 aInfo;
uniform float uTime;
varying vec2 vUv;
varying float vFade;
void main() {
  float age = (uTime - aInfo.x) / ${RING_LIFE.toFixed(2)};
  float alive = step(0.0, age) * step(age, 1.0);
  float radius = aInfo.y * (0.12 + 0.88 * (1.0 - pow(1.0 - clamp(age, 0.0, 1.0), 2.0)));
  vUv = position.xz * 2.0;
  vFade = alive * aInfo.z * pow(1.0 - clamp(age, 0.0, 1.0), 1.6);
  // A slot that is not alive collapses to a point, so it produces no fragments.
  radius *= alive;
  vec3 world = aCenter + vec3(position.x * 2.0 * radius, 0.045, position.z * 2.0 * radius);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const RING_FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying float vFade;
void main() {
  float r = length(vUv);
  float ring = smoothstep(0.62, 0.86, r) * (1.0 - smoothstep(0.86, 1.0, r));
  float inner = smoothstep(0.30, 0.55, r) * (1.0 - smoothstep(0.55, 0.7, r)) * 0.4;
  float a = (ring + inner) * vFade * 0.55;
  gl_FragColor = vec4(vec3(0.92, 0.97, 1.0), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const DROP_VERTEX = /* glsl */ `
attribute vec3 aOrigin;
attribute vec4 aVelocity;
uniform float uTime;
uniform float uViewHeight;
varying float vAlpha;
void main() {
  float t = uTime - aVelocity.w;
  float alive = step(0.0, t) * step(t, ${DROP_LIFE.toFixed(2)});
  vec3 world = aOrigin + aVelocity.xyz * t + vec3(0.0, -9.0 * 0.5 * t * t, 0.0);
  vec4 mv = viewMatrix * vec4(world, 1.0);
  vAlpha = alive * (1.0 - t / ${DROP_LIFE.toFixed(2)});
  gl_PointSize = alive * clamp(0.05 * uViewHeight / max(0.5, -mv.z), 1.0, 8.0);
  gl_Position = projectionMatrix * mv;
}
`;

const DROP_FRAGMENT = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.15, d) * vAlpha * 0.85;
  gl_FragColor = vec4(vec3(0.9, 0.96, 1.0), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Rings and droplets on the water. Each effect lives for about a second and then its slot is reused. */
export function createWaterEffects(time: IUniform<number>, seed: number): WaterEffects {
  const group = new Group();
  group.name = 'water-effects';

  const base = new PlaneGeometry(1, 1);
  base.rotateX(-Math.PI / 2);
  const ringGeometry = new InstancedBufferGeometry();
  ringGeometry.index = base.index;
  ringGeometry.setAttribute('position', base.getAttribute('position'));
  const centers = new InstancedBufferAttribute(new Float32Array(RING_COUNT * 3), 3);
  const infos = new InstancedBufferAttribute(new Float32Array(RING_COUNT * 3).fill(-100), 3);
  centers.setUsage(DynamicDrawUsage);
  infos.setUsage(DynamicDrawUsage);
  ringGeometry.setAttribute('aCenter', centers);
  ringGeometry.setAttribute('aInfo', infos);
  ringGeometry.instanceCount = RING_COUNT;
  const ringMaterial = new ShaderMaterial({
    vertexShader: RING_VERTEX,
    fragmentShader: RING_FRAGMENT,
    uniforms: { uTime: time },
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const rings = new Mesh(ringGeometry, ringMaterial);
  rings.frustumCulled = false;
  rings.renderOrder = 9;
  group.add(rings);

  const dropGeometry = new BufferGeometry();
  dropGeometry.setAttribute('position', new BufferAttribute(new Float32Array(DROP_COUNT * 3), 3));
  const origins = new Float32BufferAttribute(new Float32Array(DROP_COUNT * 3), 3);
  const velocities = new Float32BufferAttribute(new Float32Array(DROP_COUNT * 4).fill(0), 4);
  const velocityArray = velocities.array as Float32Array;
  for (let i = 0; i < DROP_COUNT; i += 1) velocityArray[i * 4 + 3] = -100;
  origins.setUsage(DynamicDrawUsage);
  velocities.setUsage(DynamicDrawUsage);
  dropGeometry.setAttribute('aOrigin', origins);
  dropGeometry.setAttribute('aVelocity', velocities);
  const dropMaterial = new ShaderMaterial({
    vertexShader: DROP_VERTEX,
    fragmentShader: DROP_FRAGMENT,
    uniforms: { uTime: time, uViewHeight: { value: 720 } },
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const drops = new Points(dropGeometry, dropMaterial);
  drops.frustumCulled = false;
  drops.renderOrder = 12;
  group.add(drops);

  const rng = createRng(mixSeed(seed, 41, 7));
  let nextRing = 0;
  let nextDrop = 0;
  const ripple = (x: number, y: number, z: number, radius: number, strength: number): void => {
    const centerArray = centers.array as Float32Array;
    const infoArray = infos.array as Float32Array;
    const slot = nextRing;
    nextRing = (nextRing + 1) % RING_COUNT;
    centerArray[slot * 3] = x;
    centerArray[slot * 3 + 1] = y;
    centerArray[slot * 3 + 2] = z;
    infoArray[slot * 3] = time.value;
    infoArray[slot * 3 + 1] = radius;
    infoArray[slot * 3 + 2] = strength;
    centers.needsUpdate = true;
    infos.needsUpdate = true;
  };

  return {
    group,
    ripple,
    splash(x, y, z, size = 1): void {
      ripple(x, y, z, 1.8 * size, 0.9);
      if (size > 1) {
        // Rings inside and beyond the main one, so a heavy splash spreads in waves.
        ripple(x, y, z, size, 0.7);
        ripple(x, y, z, 2.7 * size, 0.5);
      }
      const originArray = origins.array as Float32Array;
      const count = Math.min(MAX_DROPS_PER_SPLASH, Math.round(DROPS_PER_SPLASH * size * size));
      const lift = Math.sqrt(size);
      for (let i = 0; i < count; i += 1) {
        const slot = nextDrop;
        nextDrop = (nextDrop + 1) % DROP_COUNT;
        const angle = rng.range(0, Math.PI * 2);
        const spread = rng.range(0.2, 1.3) * size;
        originArray[slot * 3] = x;
        originArray[slot * 3 + 1] = y + 0.05;
        originArray[slot * 3 + 2] = z;
        velocityArray[slot * 4] = Math.cos(angle) * spread;
        velocityArray[slot * 4 + 1] = rng.range(2.2, 4.4) * lift;
        velocityArray[slot * 4 + 2] = Math.sin(angle) * spread;
        velocityArray[slot * 4 + 3] = time.value;
      }
      origins.needsUpdate = true;
      velocities.needsUpdate = true;
    },
    setViewHeight(pixels): void {
      const height = dropMaterial.uniforms['uViewHeight'];
      if (height !== undefined) height.value = pixels;
    },
    dispose(): void {
      base.dispose();
      ringGeometry.dispose();
      ringMaterial.dispose();
      dropGeometry.dispose();
      dropMaterial.dispose();
      group.removeFromParent();
    },
  };
}
