import { describe, expect, it } from 'vitest';
import type { Kind, Layout, Placement } from '../layout/index.js';
import { createAssetRegistry } from '../registry/registry.js';
import { SCENE_GROUP_NAMES, planScene } from './index.js';

const registry = createAssetRegistry();

function place(id: string, kind: Kind, asset: string, group?: string): Placement {
  return {
    id,
    kind,
    asset,
    position: { x: 1000, y: 0, z: -2000 },
    yaw: 90,
    scale: 1.5,
    ...(group === undefined ? {} : { group }),
  };
}

function layoutOf(placements: Placement[]): Layout {
  return {
    header: {
      formatVersion: 1,
      arenaSize: { width: 60000, depth: 60000 },
      config: { id: 'showdown-60', hash: 'h' },
      coordinateConvention: 'x-east,z-south,y-up,metres',
      groundVariation: { enabled: false, tintRange: 0 },
      boundary: { topHeight: 1000, thickness: 2000 },
      zones: [],
      pathways: [],
      crossLinks: [],
    },
    placements,
    hidingAreas: [],
  };
}

describe('planScene', () => {
  const all: Placement[] = [
    place('g1', 'ground', 'terrain/ground-tile'),
    place('bd1', 'boundary', 'terrain/boundary'),
    place('w2', 'wall', 'terrain/wall-seg-2', 'formation-02'),
    place('w1', 'wall', 'terrain/wall-seg-1', 'formation-01'),
    place('b1', 'bush', 'nature/Bush_Common', 'cluster-01'),
    place('t1', 'tree', 'kenney/tree'),
    place('r1', 'rock', 'kenney/rocks'),
    place('ba1', 'barrel', 'kenney/barrel'),
    place('c1', 'crate', 'kenney/crate'),
    place('o1', 'obstacle', 'kenney/crate'),
    place('p1', 'plant', 'nature/Plant_1'),
    place('d1', 'decoration', 'kenney/flowers'),
  ];

  it('maps every Kind to one of the seven groups and sets group paths', () => {
    const r = planScene(layoutOf(all), registry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const byId = new Map(r.value.nodes.map((n) => [n.placementId, n.groupPath]));
    expect(byId.get('g1')).toEqual(['ground']);
    expect(byId.get('bd1')).toEqual(['boundary']);
    expect(byId.get('w1')).toEqual(['walls', 'formation-01']);
    expect(byId.get('b1')).toEqual(['bushes', 'cluster-01']);
    expect(byId.get('t1')).toEqual(['trees']);
    for (const id of ['r1', 'ba1', 'c1', 'o1']) expect(byId.get(id)).toEqual(['cover']);
    for (const id of ['p1', 'd1']) expect(byId.get(id)).toEqual(['plants']);
    expect(r.value.sceneGroups).toEqual([...SCENE_GROUP_NAMES]);
    expect(r.value.sceneGroups).toHaveLength(7);
    expect(r.value.nodes).toHaveLength(all.length);
  });

  it('orders nodes by group path then placement id, independent of input order', () => {
    const a = planScene(layoutOf(all), registry);
    const b = planScene(layoutOf([...all].reverse()), registry);
    expect(a).toEqual(b);
    if (!a.ok) return;
    const keys = a.value.nodes.map((n) => `${n.groupPath.join('/')}#${n.placementId}`);
    expect(keys).toEqual([...keys].sort());
    expect(keys.indexOf('walls/formation-01#w1')).toBeLessThan(keys.indexOf('walls/formation-02#w2'));
  });

  it('copies transform fields', () => {
    const r = planScene(layoutOf([place('t1', 'tree', 'kenney/tree')]), registry);
    expect(r.ok && r.value.nodes[0]).toMatchObject({
      assetId: 'kenney/tree',
      positionMm: [1000, 0, -2000],
      yawDeg: 90,
      scale: 1.5,
    });
  });

  it('returns errors for unknown assets and returns no plan', () => {
    const r = planScene(
      layoutOf([place('t1', 'tree', 'nope/missing'), place('t2', 'tree', 'kenney/tree'), place('t3', 'tree', 'nope/other')]),
      registry,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.map((e) => e.code)).toEqual(['unknown-asset', 'unknown-asset']);
    expect(r.errors[0]).toMatchObject({ path: 'placements[0].asset', placementId: 't1' });
  });

  it('returns an error for a wall or bush without a group', () => {
    const r = planScene(layoutOf([place('w1', 'wall', 'terrain/wall-seg-1'), place('b1', 'bush', 'nature/Bush_Common')]), registry);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.code)).toEqual(['missing-group', 'missing-group']);
  });
});
