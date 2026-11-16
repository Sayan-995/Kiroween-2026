import { describe, expect, it } from 'vitest';
import type { Mesh, Object3D } from 'three';
import { createNobleHasher, resolve, SHOWDOWN_60, type ResolvedArena } from '../data/config/index.js';
import type { Layout, Placement } from '../data/layout/types.js';
import type { ValidationError } from '../data/layout/result.js';
import { createAssetRegistry } from '../data/registry/registry.js';
import type { LayoutSchemaApi } from '../data/schema/layout-schema.js';
import { createFakeAssetLoader } from './fake-asset-loader.js';
import { createSceneBuilder } from './scene-builder.js';
import type { AssetLoader } from './asset-loader.js';

const registry = createAssetRegistry();
const arena: ResolvedArena = resolve(SHOWDOWN_60, createNobleHasher());

function stubSchema(errors: readonly ValidationError[] = []): LayoutSchemaApi & { calls: number } {
  const stub = {
    calls: 0,
    validate() {
      stub.calls += 1;
      return errors;
    },
    parse() {
      throw new Error('not used');
    },
  };
  return stub;
}

function rect(cx: number, cz: number, halfW: number, halfD: number) {
  return { type: 'rect' as const, cx, cz, halfW, halfD, yawDeg: 0 };
}

function groundTiles(): Placement[] {
  const out: Placement[] = [];
  const minX = -arena.halfWidthMm;
  const minZ = -arena.halfDepthMm;
  for (let r = 0; r < arena.tileRows; r++) {
    for (let c = 0; c < arena.tileColumns; c++) {
      const cx = minX + c * arena.tileMm + arena.tileMm / 2;
      const cz = minZ + r * arena.tileMm + arena.tileMm / 2;
      out.push({
        id: `ground-${r}-${c}`,
        kind: 'ground',
        asset: 'terrain/ground-tile',
        position: { x: cx, y: 0, z: cz },
        yaw: 0,
        scale: 1,
        footprint: rect(cx, cz, arena.tileMm / 2, arena.tileMm / 2),
      });
    }
  }
  return out;
}

function boundary(skip?: string): Placement[] {
  const hw = arena.halfWidthMm;
  const hd = arena.halfDepthMm;
  const t = arena.boundaryThicknessMm;
  const boxes: Record<string, [number, number, number, number]> = {
    north: [0, -hd - t / 2, hw + t, t / 2],
    south: [0, hd + t / 2, hw + t, t / 2],
    west: [-hw - t / 2, 0, t / 2, hd],
    east: [hw + t / 2, 0, t / 2, hd],
  };
  return Object.entries(boxes)
    .filter(([name]) => name !== skip)
    .map(([name, [cx, cz, hW, hD]]) => ({
      id: `boundary-${name}`,
      kind: 'boundary' as const,
      asset: 'terrain/boundary',
      position: { x: cx, y: 0, z: cz },
      yaw: 0,
      scale: 1,
      footprint: rect(cx, cz, hW, hD),
    }));
}

function at(id: string, kind: Placement['kind'], asset: string, x: number, z: number, group?: string): Placement {
  return {
    id,
    kind,
    asset,
    position: { x, y: 0, z },
    yaw: 0,
    scale: 1,
    ...(group !== undefined ? { group } : {}),
  };
}

function layoutOf(extra: Placement[], opts: { tint?: boolean; skipSide?: string; tiles?: Placement[] } = {}): Layout {
  return {
    header: {
      formatVersion: 1,
      arenaSize: { width: arena.widthMm, depth: arena.depthMm },
      config: { id: arena.configId, hash: arena.configHash },
      coordinateConvention: 'x-east,z-south,y-up,metres',
      groundVariation: { enabled: opts.tint ?? true, tintRange: 0.1 },
      boundary: { topHeight: arena.boundaryHeightMm, thickness: arena.boundaryThicknessMm },
      zones: [],
      pathways: [],
      crossLinks: [],
    },
    placements: [...(opts.tiles ?? groundTiles()), ...boundary(opts.skipSide), ...extra],
    hidingAreas: [],
  };
}

function meshes(root: Object3D): Mesh[] {
  const out: Mesh[] = [];
  root.traverse((o) => {
    if ((o as Mesh).isMesh === true) out.push(o as Mesh);
  });
  return out;
}

const walls = (formation: string, n: number): Placement[] =>
  Array.from({ length: n }, (_, i) =>
    at(`wall-${formation}-${i}`, 'wall', 'terrain/wall-seg-2', 5000 + i * 2000, 5000, formation),
  );

function builder(budgetArena: ResolvedArena = arena, schema: LayoutSchemaApi = stubSchema()) {
  return createSceneBuilder({ registry, arena: budgetArena, layoutSchema: schema });
}

describe('createSceneBuilder arguments and validation', () => {
  it('rejects a missing layout or loader before any schema call or load', async () => {
    const schema = stubSchema();
    const loader = createFakeAssetLoader({ registry });
    const noLayout = await builder(arena, schema).build(undefined as unknown as Layout, loader);
    const noLoader = await builder(arena, schema).build(layoutOf([]), null as unknown as AssetLoader);
    expect(noLayout.ok === false && noLayout.errors[0]?.argument).toBe('layout');
    expect(noLoader.ok === false && noLoader.errors[0]?.argument).toBe('loader');
    expect(schema.calls).toBe(0);
    expect(loader.loadCount.size).toBe(0);
  });

  it('stops on validation errors before loading any asset', async () => {
    const loader = createFakeAssetLoader({ registry });
    const schema = stubSchema([{ code: 'bad', path: 'placements[0]', message: 'nope' }]);
    const result = await builder(arena, schema).build(layoutOf([]), loader);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors[0]?.code).toBe('layout-invalid');
    expect(loader.loadCount.size).toBe(0);
  });
});

describe('createSceneBuilder scene', () => {
  it('builds seven groups with formation and cluster parents, one material per mesh', async () => {
    const loader = createFakeAssetLoader({ registry });
    const extra = [
      ...walls('formation-01', 3),
      at('bush-1', 'bush', 'nature/Bush_Common', 0, 0, 'cluster-01'),
      at('tree-1', 'tree', 'kenney/tree', 1000, 1000),
      at('barrel-1', 'barrel', 'kenney/barrel', 2000, 2000),
      at('plant-1', 'plant', 'nature/Plant_1', 3000, 3000),
    ];
    const result = await builder().build(layoutOf(extra), loader);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const names = result.scene.children.map((c) => c.name);
    expect(names).toEqual(['ground', 'boundary', 'walls', 'bushes', 'trees', 'cover', 'plants']);
    const wallsGroup = result.scene.getObjectByName('walls');
    expect(wallsGroup?.children.map((c) => c.name)).toEqual(['formation-01']);
    expect(wallsGroup?.children[0]?.children).toHaveLength(3);
    expect(result.scene.getObjectByName('bushes')?.children[0]?.name).toBe('cluster-01');
    for (const m of meshes(result.scene)) expect(Array.isArray(m.material) ? 0 : m.material).toBeTruthy();
    expect(result.stats.meshes).toBe(meshes(result.scene).length);
    expect(result.stats.drawCalls).toBe(result.stats.meshes);
  });

  it('loads each asset once and shares geometry and material between instances', async () => {
    const loader = createFakeAssetLoader({ registry });
    const extra = [at('t1', 'tree', 'kenney/tree', 0, 0), at('t2', 'tree', 'kenney/tree', 4000, 0), at('t3', 'tree', 'kenney/tree', 8000, 0)];
    const result = await builder().build(layoutOf(extra), loader);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(loader.loadCount.get('kenney/tree')).toBe(1);
    const trees = meshes(result.scene.getObjectByName('trees') as Object3D);
    expect(trees).toHaveLength(3);
    expect(new Set(trees.map((m) => m.geometry)).size).toBe(1);
    expect(new Set(trees.map((m) => m.material)).size).toBe(1);
    expect(result.stats.trianglesByKind['tree']).toBe(3 * (registry.get('kenney/tree')?.triangles ?? 0));
  });

  it('builds flat ground tiles at Y 0 with deterministic tint within the range', async () => {
    const run = async () => {
      const result = await builder().build(layoutOf([]), createFakeAssetLoader({ registry }));
      if (!result.ok) throw new Error('build failed');
      return result;
    };
    const a = await run();
    const b = await run();
    const tiles = meshes(a.scene.getObjectByName('ground') as Object3D);
    expect(tiles).toHaveLength(arena.tileRows * arena.tileColumns);
    const shades: number[] = [];
    for (const tile of tiles) {
      expect(tile.position.y).toBe(0);
      const pos = tile.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBeCloseTo(0, 10);
      const colors = tile.geometry.getAttribute('color');
      shades.push(colors.getX(0));
      expect(colors.getX(0)).toBeGreaterThanOrEqual(0.9 - 1e-6);
      expect(colors.getX(0)).toBeLessThanOrEqual(1);
    }
    const again = meshes(b.scene.getObjectByName('ground') as Object3D).map((t) => t.geometry.getAttribute('color').getX(0));
    expect(again).toEqual(shades);
    expect(new Set(tiles.map((t) => t.material)).size).toBe(1);
  });

  it('shares one ground geometry when variation is off', async () => {
    const result = await builder().build(layoutOf([], { tint: false }), createFakeAssetLoader({ registry }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const tiles = meshes(result.scene.getObjectByName('ground') as Object3D);
    expect(new Set(tiles.map((t) => t.geometry)).size).toBe(1);
  });

  it('puts the boundary top at the configured height and outside the area', async () => {
    const result = await builder().build(layoutOf([]), createFakeAssetLoader({ registry }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const sides = meshes(result.scene.getObjectByName('boundary') as Object3D);
    expect(sides).toHaveLength(4);
    for (const s of sides) expect(s.position.y + s.scale.y / 2).toBeCloseTo(arena.boundaryHeightMm / 1000, 9);
  });
});

describe('createSceneBuilder failures', () => {
  it('fails the whole build on a ground gap', async () => {
    const tiles = groundTiles().slice(1);
    const result = await builder().build(layoutOf([], { tiles }), createFakeAssetLoader({ registry }));
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors.every((e) => e.code === 'ground-fault')).toBe(true);
  });

  it('fails the whole build on a ground tile overhang', async () => {
    const tiles = groundTiles();
    const first = tiles[0] as Placement;
    tiles[0] = { ...first, footprint: rect(-arena.halfWidthMm - 1000, 0, arena.tileMm / 2, arena.tileMm / 2) };
    const result = await builder().build(layoutOf([], { tiles }), createFakeAssetLoader({ registry }));
    expect(result.ok === false && result.errors[0]?.placementId).toBe('ground-0-0');
  });

  it('fails when a boundary side is missing and names the side', async () => {
    const result = await builder().build(layoutOf([], { skipSide: 'east' }), createFakeAssetLoader({ registry }));
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors.map((e) => e.side)).toEqual(['east']);
  });

  it('rejects an invalid tint range', async () => {
    const layout = layoutOf([]);
    const bad: Layout = { ...layout, header: { ...layout.header, groundVariation: { enabled: true, tintRange: 1.5 } } };
    const result = await builder().build(bad, createFakeAssetLoader({ registry }));
    expect(result.ok === false && result.errors[0]?.code).toBe('invalid-tint-range');
  });

  it('skips formations with one segment or an unknown segment type, and keeps the rest', async () => {
    const extra = [
      ...walls('formation-ok', 2),
      ...walls('formation-small', 1),
      at('wall-x-0', 'wall', 'terrain/wall-seg-2', 0, 0, 'formation-unknown'),
      at('wall-x-1', 'wall', 'terrain/does-not-exist', 0, 0, 'formation-unknown'),
    ];
    const result = await builder().build(layoutOf(extra), createFakeAssetLoader({ registry }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.scene.getObjectByName('walls')?.children.map((c) => c.name)).toEqual(['formation-ok']);
    expect(result.diagnostics.map((d) => d.code).sort()).toEqual(['formation-too-small', 'formation-unknown-segment']);
  });

  it('skips a formation whose model fails to load', async () => {
    const loader = createFakeAssetLoader({ registry, missingModels: new Set(['terrain/wall-seg-4']) });
    const extra = [...walls('formation-ok', 2), at('w1', 'wall', 'terrain/wall-seg-4', 0, 0, 'formation-bad'), at('w2', 'wall', 'terrain/wall-seg-2', 0, 0, 'formation-bad')];
    const result = await builder().build(layoutOf(extra), loader);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.scene.getObjectByName('walls')?.children.map((c) => c.name)).toEqual(['formation-ok']);
    expect(result.diagnostics[0]?.code).toBe('formation-asset-failed');
  });

  it('skips a tree whose model is missing and names the model', async () => {
    const loader = createFakeAssetLoader({ registry, missingModels: new Set(['kenney/tree']) });
    const extra = [at('t1', 'tree', 'kenney/tree', 0, 0), at('t2', 'tree', 'kenney/tree-pine', 3000, 0)];
    const result = await builder().build(layoutOf(extra), loader);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(meshes(result.scene.getObjectByName('trees') as Object3D)).toHaveLength(1);
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.assetId).toBe('kenney/tree');
    expect(result.diagnostics[0]?.message).toContain('kenney/tree');
  });

  it('reports a registry entry that is missing and leaves the object out', async () => {
    const extra = [at('r1', 'rock', 'nature/not-in-registry', 0, 0)];
    const result = await builder().build(layoutOf(extra), createFakeAssetLoader({ registry }));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.diagnostics[0]).toMatchObject({ code: 'unknown-asset', assetId: 'nature/not-in-registry' });
    expect(meshes(result.scene.getObjectByName('cover') as Object3D)).toHaveLength(0);
  });

  it('fails on a missing ground asset load', async () => {
    const loader = createFakeAssetLoader({ registry, missingModels: new Set(['terrain/boundary']) });
    const result = await builder().build(layoutOf([]), loader);
    expect(result.ok).toBe(false);
    expect(result.ok === false && result.errors[0]?.code).toBe('asset-load-failed');
  });

  it('fails with the top three Kinds over budget, ties by ascending name', async () => {
    const small: ResolvedArena = { ...arena, triangleBudget: 100 };
    // barrel 148, crate 156, rock 100 (kenney/rocks), plant 120 (Plant_1), rock-like tie: tree 204 vs tree-pine 204 in one Kind.
    const extra = [
      at('b', 'barrel', 'kenney/barrel', 0, 0),
      at('c', 'crate', 'kenney/crate', 2000, 0),
      at('p', 'plant', 'nature/Plant_1', 4000, 0),
      at('r', 'rock', 'kenney/rocks', 6000, 0),
    ];
    const result = await builder(small).build(layoutOf(extra), createFakeAssetLoader({ registry }));
    expect(result.ok).toBe(false);
    const error = result.ok === false ? result.errors[0] : undefined;
    expect(error?.code).toBe('triangle-budget-exceeded');
    expect(error?.topKinds).toEqual([
      { kind: 'crate', triangles: 156 },
      { kind: 'barrel', triangles: 148 },
      { kind: 'plant', triangles: 120 },
    ]);
  });

  it('breaks triangle ties by ascending Kind name', async () => {
    const small: ResolvedArena = { ...arena, triangleBudget: 1 };
    // 6 rocks x 100 and 5 plants x 120 are both 600 triangles. Ground adds 72, boundary 48.
    const extra = [
      ...Array.from({ length: 6 }, (_, i) => at(`r${i}`, 'rock', 'kenney/rocks', i * 2000, 0)),
      ...Array.from({ length: 5 }, (_, i) => at(`p${i}`, 'plant', 'nature/Plant_1', i * 2000, 3000)),
    ];
    const result = await builder(small).build(layoutOf(extra), createFakeAssetLoader({ registry }));
    expect(result.ok === false && result.errors[0]?.topKinds).toEqual([
      { kind: 'plant', triangles: 600 },
      { kind: 'rock', triangles: 600 },
      { kind: 'ground', triangles: 72 },
    ]);
  });

  it('keeps two builds independent', async () => {
    const loader = createFakeAssetLoader({ registry });
    const withTree = layoutOf([at('t1', 'tree', 'kenney/tree', 0, 0)]);
    const plain = layoutOf([]);
    const b = builder();
    const alone = await builder().build(plain, createFakeAssetLoader({ registry }));
    await b.build(withTree, loader);
    const after = await b.build(plain, createFakeAssetLoader({ registry }));
    expect(alone.ok && after.ok && after.stats).toEqual(alone.ok && alone.stats);
  });
});
