import { describe, expect, it } from 'vitest';
import { assertRuleInts, buildModuleGraph, cmFromMetres, createModuleRng, pointInPolygon, stateHash } from '../dist/index.js';

describe('expedition building blocks', () => {
  it('rounds centimetres away from zero and checks nested values', () => {
    expect(cmFromMetres(0.005)).toBe(1);
    expect(cmFromMetres(-0.005)).toBe(-1);
    expect(() => assertRuleInts({ value: 1.5 })).toThrow('payload.value');
  });
  it('uses stable independent module streams and restores state', () => {
    const first = createModuleRng(42, 'alpha');
    const second = createModuleRng(42, 'beta');
    const expected = createModuleRng(42, 'beta');
    first.nextInt(0, 100);
    expect(second.nextInt(0, 100)).toBe(expected.nextInt(0, 100));
    const restored = createModuleRng(42, 'beta', second.serialise());
    expect(second.nextInt(0, 100)).toBe(restored.nextInt(0, 100));
  });
  it('orders registries and rejects duplicate identifiers', () => {
    const base = { version: 1, initialState: () => ({}), commands: {}, reducers: {}, systems: [], observers: [] };
    const graph = buildModuleGraph([{ ...base, id: 'z', dependsOn: ['a'] }, { ...base, id: 'a', dependsOn: [] }]);
    expect(graph.ok && graph.value.modules.map((module) => module.id)).toEqual(['a', 'z']);
    expect(buildModuleGraph([{ ...base, id: 'a', dependsOn: [] }, { ...base, id: 'a', dependsOn: [] }]).ok).toBe(false);
  });
  it('handles polygon boundaries and canonical state hashes', () => {
    const polygon = [[0, 0], [10, 0], [10, 10], [0, 10]];
    expect(pointInPolygon([0, 5], polygon)).toBe(true);
    expect(pointInPolygon([11, 5], polygon)).toBe(false);
    expect(stateHash({ b: 2, a: 1 })).toBe(stateHash({ a: 1, b: 2 }));
  });
});
