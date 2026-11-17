import { describe, expect, it } from 'vitest';
import routeFile from '../../../../config/test-route.json';
import { createTestRoute, parseTestRoute, resolveTestSpots } from './test-route.js';
import type { RouteTerrain, TestRouteConfig } from './test-route.js';

function config(): TestRouteConfig {
  const parsed = parseTestRoute(routeFile);
  if (!parsed.ok) throw new Error(parsed.error.join('; '));
  return parsed.value;
}

/** A 100 m square map: flat ground at height 3, a lake in the south-east quarter, a clump of trees in the north-west, a trunk at the map centre. */
function terrain(): RouteTerrain {
  const trees = [] as { x: number; z: number }[];
  for (let i = 0; i < 20; i += 1) trees.push({ x: -30 + (i % 5) * 2, z: -30 + Math.floor(i / 5) * 2 });
  trees.push({ x: 40, z: -40 });
  return {
    bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 },
    feetAt: (x, z) => (Math.abs(x) <= 50 && Math.abs(z) <= 50 ? { x, y: 3, z } : undefined),
    isClear: (x, z) => Math.hypot(x, z) > 2,
    inLargeWater: (x, z) => x > 5 && z > 5,
    treeSites: trees,
  };
}

describe('parseTestRoute', () => {
  it('accepts the shipped config', () => {
    expect(config().spots.map((s) => s.id)).toEqual(['spawn', 'forest', 'water', 'overview']);
  });

  it('reports a wrong kind, a duplicated id and a bad pitch', () => {
    const bad = { ...routeFile, spots: [{ id: 'a', kind: 'moon', yawDeg: 0, pitchDeg: 0 }, { id: 'a', kind: 'spawn', yawDeg: 0, pitchDeg: 95 }] };
    const parsed = parseTestRoute(bad);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error.length).toBeGreaterThanOrEqual(3);
  });
});

describe('resolveTestSpots', () => {
  const resolved = resolveTestSpots(config(), terrain(), { x: 10, z: -10 });
  const byId = (id: string) => resolved.spots.find((s) => s.id === id);

  it('places every spot on the ground', () => {
    expect(resolved.problems).toEqual([]);
    expect(resolved.spots).toHaveLength(4);
    for (const spot of resolved.spots) expect(spot.feet.y).toBe(3);
  });

  it('puts the forest spot next to the tree clump and not next to the lone tree', () => {
    const feet = byId('forest')?.feet;
    expect(feet).toBeDefined();
    expect(Math.hypot((feet?.x ?? 0) + 28, (feet?.z ?? 0) + 28)).toBeLessThan(12);
  });

  it('puts the water spot in the middle of the lake', () => {
    const feet = byId('water')?.feet;
    expect(feet?.x).toBeGreaterThan(20);
    expect(feet?.z).toBeGreaterThan(20);
  });

  it('puts the overview camera high above and away from a clear spot near the map centre', () => {
    const spot = byId('overview');
    expect(Math.hypot(spot?.feet.x ?? 99, spot?.feet.z ?? 99)).toBeLessThanOrEqual(4);
    expect(spot?.eye?.y).toBeGreaterThan(100);
  });

  it('is repeatable', () => {
    expect(resolveTestSpots(config(), terrain(), { x: 10, z: -10 })).toEqual(resolved);
  });

  it('reports a spot that cannot be placed instead of guessing', () => {
    const dry: RouteTerrain = { ...terrain(), inLargeWater: () => false, treeSites: [] };
    const result = resolveTestSpots(config(), dry, { x: 10, z: -10 });
    expect(result.spots.map((s) => s.id)).toEqual(['spawn', 'overview']);
    expect(result.problems).toHaveLength(2);
  });
});

describe('createTestRoute', () => {
  it('steps through the spots, wraps around, and gives the view back on release', () => {
    const { spots } = resolveTestSpots(config(), terrain(), { x: 10, z: -10 });
    const visited: string[] = [];
    const route = createTestRoute(spots, (spot) => visited.push(spot.id));
    expect(route.current).toBeUndefined();
    for (let i = 0; i < 5; i += 1) route.next();
    expect(visited).toEqual(['spawn', 'forest', 'water', 'overview', 'spawn']);
    expect(route.label).toContain('spawn');
    route.release();
    expect(route.current).toBeUndefined();
    expect(route.eye).toBeUndefined();
  });
});
