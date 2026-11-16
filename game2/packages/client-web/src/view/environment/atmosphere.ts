import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Group,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { Camera, IUniform } from 'three';
import { createRng, mixSeed } from './rng.js';

export interface AtmosphereOptions {
  /** Direction from the world toward the sun. */
  readonly sunDirection: Vector3;
  readonly time: IUniform<number>;
  readonly seed: number;
  /** Where a light shaft may touch the ground: a list of ground points, for example tree positions. */
  readonly anchors: readonly { readonly x: number; readonly y: number; readonly z: number }[];
  readonly shaftCount?: number;
  readonly moteCount?: number;
}

export interface Atmosphere {
  readonly group: Group;
  update(camera: Camera, viewHeightPixels: number): void;
  dispose(): void;
}

const SHAFT_VERTEX = /* glsl */ `
attribute vec3 aStart;
attribute vec4 aShape;
uniform vec3 uSun;
uniform float uTime;
varying vec2 vUv;
varying float vAlpha;
void main() {
  float t = 1.0 - uv.y;
  vec3 axis = -uSun * aShape.z;
  vec3 p = aStart + axis * t;
  vec3 toCamera = cameraPosition - p;
  vec3 right = normalize(cross(axis, toCamera));
  float side = position.x * 2.0;
  p += right * side * aShape.x * (0.75 + 0.5 * t);
  vUv = vec2(side * 0.5 + 0.5, t);
  float away = distance(p, cameraPosition);
  float facing = dot(normalize(p - cameraPosition), uSun);
  float towardSun = 0.3 + 0.7 * smoothstep(-0.3, 0.9, facing);
  float flicker = 0.6 + 0.4 * sin(uTime * 0.35 + aShape.y * 6.2832);
  vAlpha = towardSun * flicker * (1.0 - smoothstep(45.0, 100.0, away)) * smoothstep(2.0, 7.0, away);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const SHAFT_FRAGMENT = /* glsl */ `
varying vec2 vUv;
varying float vAlpha;
void main() {
  float edge = smoothstep(0.0, 0.55, 1.0 - abs(vUv.x * 2.0 - 1.0));
  float along = smoothstep(0.0, 0.2, vUv.y) * (1.0 - smoothstep(0.5, 1.0, vUv.y));
  float a = edge * edge * along * vAlpha * 0.16;
  gl_FragColor = vec4(vec3(1.0, 0.86, 0.58), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const MOTE_VERTEX = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uSun;
uniform float uTime;
uniform float uViewHeight;
varying float vAlpha;
const vec3 BOX = vec3(44.0, 16.0, 44.0);
void main() {
  vec3 p = aSeed.xyz * BOX;
  p += vec3(sin(uTime * 0.23 + aSeed.w * 40.0) * 1.6, sin(uTime * 0.31 + aSeed.w * 23.0) * 0.8, cos(uTime * 0.19 + aSeed.w * 31.0) * 1.6);
  p += vec3(0.35, 0.05, 0.18) * uTime;
  vec3 rel = mod(p - cameraPosition + BOX * 0.5, BOX) - BOX * 0.5;
  rel.y -= 1.5;
  vec3 world = cameraPosition + rel;
  vec4 mv = viewMatrix * vec4(world, 1.0);
  float away = length(rel);
  float facing = dot(normalize(rel), uSun);
  float towardSun = 0.35 + 0.65 * smoothstep(-0.4, 0.9, facing);
  float twinkle = 0.55 + 0.45 * sin(uTime * (1.2 + aSeed.w * 2.0) + aSeed.w * 90.0);
  vAlpha = towardSun * twinkle * (1.0 - smoothstep(14.0, 22.0, away)) * smoothstep(0.8, 3.0, away);
  gl_PointSize = clamp(0.012 * uViewHeight / max(0.5, -mv.z) * (0.6 + aSeed.w), 1.0, 5.0);
  gl_Position = projectionMatrix * mv;
}
`;

const MOTE_FRAGMENT = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.05, d) * vAlpha * 0.7;
  gl_FragColor = vec4(vec3(1.0, 0.92, 0.7), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Faint light shafts through the canopy and slow drifting pollen and dust. All drawn with additive blending and no shadows. */
export function createAtmosphere(options: AtmosphereOptions): Atmosphere {
  const sun = options.sunDirection.clone().normalize();
  const group = new Group();
  group.name = 'atmosphere';
  const shaftCount = options.shaftCount ?? 160;
  const moteCount = options.moteCount ?? 420;
  const rng = createRng(mixSeed(options.seed, 5, 99));

  // Shafts: a tall flat strip that always turns to face the camera, from above the canopy down to the ground.
  const base = new PlaneGeometry(1, 1);
  const shaftGeometry = new InstancedBufferGeometry();
  shaftGeometry.index = base.index;
  shaftGeometry.setAttribute('position', base.getAttribute('position'));
  shaftGeometry.setAttribute('uv', base.getAttribute('uv'));
  const starts = new Float32Array(shaftCount * 3);
  const shapes = new Float32Array(shaftCount * 4);
  let placed = 0;
  for (let i = 0; i < shaftCount && options.anchors.length > 0; i += 1) {
    const anchor = options.anchors[Math.floor(rng.next() * options.anchors.length)];
    if (anchor === undefined) continue;
    const length = rng.range(24, 40);
    const x = anchor.x + rng.range(-4, 4);
    const z = anchor.z + rng.range(-4, 4);
    starts[placed * 3] = x + sun.x * length;
    starts[placed * 3 + 1] = anchor.y + sun.y * length;
    starts[placed * 3 + 2] = z + sun.z * length;
    shapes[placed * 4] = rng.range(1.2, 3.2);
    shapes[placed * 4 + 1] = rng.next();
    shapes[placed * 4 + 2] = length;
    shapes[placed * 4 + 3] = rng.next();
    placed += 1;
  }
  shaftGeometry.setAttribute('aStart', new InstancedBufferAttribute(starts, 3));
  shaftGeometry.setAttribute('aShape', new InstancedBufferAttribute(shapes, 4));
  shaftGeometry.instanceCount = placed;
  const shaftMaterial = new ShaderMaterial({
    vertexShader: SHAFT_VERTEX,
    fragmentShader: SHAFT_FRAGMENT,
    uniforms: { uSun: { value: sun }, uTime: options.time },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
  });
  const shafts = new Mesh(shaftGeometry, shaftMaterial);
  shafts.frustumCulled = false;
  shafts.renderOrder = 10;
  group.add(shafts);

  // Motes: points that wrap around the camera inside a box, so there are always some near the player and none far away.
  const moteGeometry = new BufferGeometry();
  const seeds = new Float32Array(moteCount * 4);
  for (let i = 0; i < moteCount * 4; i += 1) seeds[i] = rng.next();
  moteGeometry.setAttribute('aSeed', new Float32BufferAttribute(seeds, 4));
  moteGeometry.setAttribute('position', new BufferAttribute(new Float32Array(moteCount * 3), 3));
  const moteMaterial = new ShaderMaterial({
    vertexShader: MOTE_VERTEX,
    fragmentShader: MOTE_FRAGMENT,
    uniforms: { uSun: { value: sun }, uTime: options.time, uViewHeight: { value: 720 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
  });
  const motes = new Points(moteGeometry, moteMaterial);
  motes.frustumCulled = false;
  motes.renderOrder = 11;
  group.add(motes);

  return {
    group,
    update(_camera, viewHeightPixels): void {
      const height = moteMaterial.uniforms['uViewHeight'];
      if (height !== undefined) height.value = viewHeightPixels;
    },
    dispose(): void {
      base.dispose();
      shaftGeometry.dispose();
      shaftMaterial.dispose();
      moteGeometry.dispose();
      moteMaterial.dispose();
      group.removeFromParent();
    },
  };
}
