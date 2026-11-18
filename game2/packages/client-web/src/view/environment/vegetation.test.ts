import { BoxGeometry, InstancedMesh, MeshStandardMaterial, Vector2 } from 'three';
import { describe, expect, it } from 'vitest';
import qualityFile from '../../../../../config/quality.json';
import { parseQualityConfig } from '../../quality/quality-config.js';
import { createQualityController } from '../../quality/quality-controller.js';
import type { GroundMap } from './ground-map.js';
import { createNoiseField } from './noise.js';
import { createVegetation, distanceToChunk, grassShare } from './vegetation.js';

const parsed = parseQualityConfig(qualityFile);
if (!parsed.ok) throw new Error('config/quality.json is invalid');
const config = parsed.value;

const flatGround: GroundMap = {
  treeBases: [],
  inLargeWater: () => false,
  sample(_x, _z, out): boolean {
    Object.assign(out, { height: 0, normalY: 1, r: 0.2, g: 0.5, b: 0.15, blocked: false, nearRock: false, water: 0 });
    return true;
  },
};

function setup(preset: 'low' | 'medium' | 'high') {
  const quality = createQualityController(config, preset);
  const stoneMaterial = new MeshStandardMaterial();
  const noise = createNoiseField(64, 7);
  const vegetation = createVegetation({
    ground: flatGround,
    noise,
    time: { value: 0 },
    seed: 11,
    stoneGeometry: new BoxGeometry(1, 1, 1),
    stoneMaterial,
    density: 1,
    canopyAt: () => 0,
    quality,
  });
  vegetation.warmup(0, 0);
  const meshes = (): InstancedMesh[] => vegetation.group.children.filter((c): c is InstancedMesh => (c as InstancedMesh).isInstancedMesh === true);
  const grass = (): InstancedMesh[] => meshes().filter((m) => m.material !== stoneMaterial);
  const drawn = (list: InstancedMesh[]): number => list.reduce((sum, m) => sum + (m.visible ? m.count : 0), 0);
  return { quality, vegetation, meshes, grass, drawn };
}

describe('grassShare', () => {
  it('keeps everything up to the fade start, thins to a tenth at the edge and draws nothing beyond', () => {
    expect(grassShare(0, 33, 1)).toBe(1);
    expect(grassShare(18, 33, 1)).toBeCloseTo(1, 6);
    expect(grassShare(33 - 1e-9, 33, 1)).toBeCloseTo(0.1, 6);
    expect(grassShare(33, 33, 1)).toBe(0);
    expect(grassShare(50, 33, 1)).toBe(0);
  });

  it('never rises with distance and scales with density', () => {
    for (const radius of [20, 28, 33]) {
      let last = Number.POSITIVE_INFINITY;
      for (let d = 0; d <= radius + 5; d += 0.5) {
        const share = grassShare(d, radius, 0.7);
        expect(share).toBeLessThanOrEqual(last);
        expect(share).toBeGreaterThanOrEqual(0);
        expect(share).toBeLessThanOrEqual(0.7);
        last = share;
      }
    }
  });
});

describe('distanceToChunk', () => {
  it('is zero inside the chunk and the straight distance to its nearest edge or corner outside', () => {
    expect(distanceToChunk(5, 5, 0, 0)).toBe(0);
    expect(distanceToChunk(-3, 10, 0, 0)).toBe(3);
    expect(distanceToChunk(27, 28, 0, 0)).toBe(5);
  });
});

describe('createVegetation with a quality controller', () => {
  it('draws less grass on lower presets without rebuilding any chunk', () => {
    const { quality, vegetation, grass, drawn } = setup('high');
    const before = grass();
    const high = drawn(before);
    expect(high).toBeGreaterThan(0);
    quality.set('low');
    vegetation.update(0, 0);
    const after = grass();
    expect(after.filter((m) => before.includes(m)).length).toBe(before.length);
    expect(drawn(after)).toBeLessThan(high * 0.5);
    quality.set('high');
    vegetation.update(0, 0);
    expect(drawn(grass())).toBe(high);
    vegetation.dispose();
  });

  it('keeps the full grass up close on High and uses the cheaper tuft only beyond half the distance', () => {
    const { vegetation, grass } = setup('high');
    const triangles = (m: InstancedMesh): number => (m.geometry.index?.count ?? 0) / 3;
    const visible = grass().filter((m) => m.visible);
    const nearMeshes = visible.filter((m) => triangles(m) === 21);
    expect(nearMeshes.length).toBeGreaterThan(0);
    expect(visible.some((m) => triangles(m) === 9)).toBe(true);
    // Chunks next to the player keep every instance they have.
    expect(nearMeshes.every((m) => m.count > 0)).toBe(true);
    vegetation.dispose();
  });

  it('follows the preset fade range on the plant shader', () => {
    const { quality, vegetation, grass } = setup('high');
    const mesh = grass()[0];
    expect(mesh).toBeDefined();
    const material = mesh?.material as MeshStandardMaterial;
    const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '', fragmentShader: '' };
    material.onBeforeCompile(shader as never, undefined as never);
    const fade = shader.uniforms['uFade']?.value as Vector2;
    expect(fade.x).toBeCloseTo(18, 6);
    expect(fade.y).toBe(33);
    quality.set('low');
    expect(fade.y).toBe(20);
    expect(fade.x).toBeCloseTo((20 * 18) / 33, 6);
    vegetation.dispose();
  });

  it('gives the same chunks for the same seed', () => {
    const a = setup('high');
    const b = setup('high');
    expect(a.grass().map((m) => m.count)).toEqual(b.grass().map((m) => m.count));
    a.vegetation.dispose();
    b.vegetation.dispose();
  });
});
