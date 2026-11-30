import { MeshStandardMaterial, ShaderChunk, Texture, Vector4 } from 'three';
import type { IUniform, WebGLProgramParametersWithUniforms } from 'three';
import { describe, expect, it } from 'vitest';
import { enhanceGround } from './terrain-materials.js';
import type { TerrainShaderInputs } from './terrain-materials.js';

const inputs: TerrainShaderInputs = {
  time: { value: 0 },
  noise: new Texture(),
  gradient: new Texture(),
  treeMask: new Texture(),
  treeMaskRect: new Vector4(),
};

function compile(waterSimple: IUniform<number>): WebGLProgramParametersWithUniforms {
  const material = new MeshStandardMaterial();
  enhanceGround(material, inputs, waterSimple);
  const shader = {
    uniforms: {},
    vertexShader: ShaderChunk.meshphysical_vert,
    fragmentShader: ShaderChunk.meshphysical_frag,
  } as unknown as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, undefined as never);
  return shader;
}

describe('enhanceGround water switch', () => {
  it('shares the given uniform with the shader, so a later change reaches it without a recompile', () => {
    const waterSimple: IUniform<number> = { value: 0 };
    const shader = compile(waterSimple);
    expect(shader.uniforms['uWaterSimple']).toBe(waterSimple);
    waterSimple.value = 1;
    expect(shader.uniforms['uWaterSimple']?.value).toBe(1);
  });

  it('puts the light patterns, ripples and foam behind the switch', () => {
    const { fragmentShader } = compile({ value: 0 });
    expect(fragmentShader).toContain('uniform float uWaterSimple;');
    const branch = fragmentShader.split('if (uWaterSimple < 0.5) {');
    expect(branch).toHaveLength(3);
    expect(branch[1]).toContain('gCaustic');
    expect(branch[2]).toContain('gFoam');
  });
});
