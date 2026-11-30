import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry, Vector3 } from 'three';
import type { Texture } from 'three';

export interface SkyColors {
  readonly zenith: number;
  readonly horizon: number;
  readonly ground: number;
  readonly sun: number;
}

export interface Sky {
  /** The dome drawn behind the world. Move it with the camera. */
  readonly dome: Mesh;
  /** A copy small enough to be captured into a lighting environment. */
  createProbeDome(): Mesh;
  setTime(seconds: number): void;
  dispose(): void;
}

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * p;
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uTime;
uniform float uClouds;
uniform sampler2D uNoise;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float up = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(up, 0.0, 1.0), 0.5));
  col = mix(uHorizon, col, smoothstep(0.0, 0.10, up));
  col = mix(col, uGround, smoothstep(0.0, -0.25, up));

  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  col += uSunColor * (pow(sd, 900.0) * 14.0 + pow(sd, 24.0) * 0.30 + pow(sd, 4.0) * 0.10);

  if (uClouds > 0.0 && up > 0.0) {
    // A high thin layer of wisps, drifting the other way, under a lower layer of full clouds with grey bases and bright rims toward the sun.
    vec2 uvHigh = d.xz / (up + 0.35) * 0.22 + vec2(uTime * 0.0025, -uTime * 0.001) + 0.7;
    float nHigh = texture2D(uNoise, uvHigh).r * 0.55 + texture2D(uNoise, uvHigh * 3.1).g * 0.45;
    float cHigh = smoothstep(0.55, 0.8, nHigh) * 0.45 * smoothstep(0.02, 0.3, up);
    col = mix(col, vec3(0.95, 0.97, 1.0), cHigh * uClouds);

    vec2 uv = d.xz / (up + 0.18) * 0.35 + vec2(uTime * 0.0042, uTime * 0.0016);
    float n = texture2D(uNoise, uv).g * 0.6 + texture2D(uNoise, uv * 2.7 + 0.3).r * 0.4;
    float c = smoothstep(0.50, 0.76, n) * smoothstep(0.0, 0.25, up);
    float body = smoothstep(0.52, 0.92, n);
    vec3 cloudCol = mix(vec3(0.66, 0.73, 0.84), vec3(1.0, 0.99, 0.96), body);
    cloudCol += uSunColor * pow(sd, 5.0) * 0.4;
    col = mix(col, cloudCol, c * 0.92 * uClouds);
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createSky(colors: SkyColors, sunDirection: Vector3, noise: Texture): Sky {
  const make = (clouds: number): ShaderMaterial =>
    new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenith: { value: new Color(colors.zenith) },
        uHorizon: { value: new Color(colors.horizon) },
        uGround: { value: new Color(colors.ground) },
        uSunColor: { value: new Color(colors.sun) },
        uSunDir: { value: sunDirection.clone() },
        uTime: { value: 0 },
        uClouds: { value: clouds },
        uNoise: { value: noise },
      },
    });

  const material = make(1);
  const geometry = new SphereGeometry(1, 40, 24);
  const dome = new Mesh(geometry, material);
  dome.scale.setScalar(1800);
  dome.renderOrder = -1000;
  dome.frustumCulled = false;

  const probeMaterial = make(0);
  return {
    dome,
    createProbeDome(): Mesh {
      const probe = new Mesh(geometry, probeMaterial);
      probe.scale.setScalar(50);
      return probe;
    },
    setTime(seconds: number): void {
      const time = material.uniforms['uTime'];
      if (time !== undefined) time.value = seconds;
    },
    dispose(): void {
      geometry.dispose();
      material.dispose();
      probeMaterial.dispose();
    },
  };
}
