import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { assertRuleInts, buildModuleGraph, createExpeditionEngine, createMemoryLogStore, createModuleRng, pointInPolygon, replay, stateHash, verify } from '../dist/index.js';

const zones = { formatVersion: 1, zones: [
  { id: 'shipwreck-cove', name: 'Shipwreck Cove', polygon: [[0, 0], [100, 0], [100, 100]], points: [{ id: 'spawn', at: [1, 0, 1] }, { id: 'camp', at: [2, 0, 2] }] },
  ...['tidal-shrine', 'jungle-observatory', 'cliff-settlement', 'true-vault', 'decoy-vault'].map((id, index) => {
    const x = (index + 1) * 200;
    return { id, name: id, polygon: [[x, 0], [x + 100, 0], [x + 100, 100]], points: [] };
  }),
] };
const pose = (x, z) => ({ member: 'p1', feet: { x, y: 0, z }, yaw: 0, grounded: true, speedCmPerS: 0, sprint: false, slowWalk: false });
const randomModule = {
  id: 'random', version: 1, dependsOn: [], initialState: () => ({ total: 0 }),
  commands: { draw: { validate: () => null, toEvents: (context) => [{ type: 'random/drawn', payload: { value: context.rng.nextInt(0, 1000) } }] } },
  reducers: { drawn: (state, event) => ({ total: state.total + event.payload.value }) },
  systems: [], observers: [],
};
const randomConfig = { seed: 73, partySize: 1, party: [{ id: 'p1', kind: 'human', role: 'unassigned' }], modules: [{ id: 'random', version: 1 }], zoneConfigVersion: 1 };
const moduleBase = { version: 1, initialState: () => ({}), commands: {}, reducers: {}, systems: [], observers: [] };

function referencePointInConvexPolygon(point, polygon) {
  let direction = 0;
  for (let index = 0; index < polygon.length; index += 1) {
    const start = polygon[index];
    const end = polygon[(index + 1) % polygon.length];
    const cross = (end[0] - start[0]) * (point[1] - start[1]) - (end[1] - start[1]) * (point[0] - start[0]);
    if (cross === 0) continue;
    const sign = Math.sign(cross);
    if (direction !== 0 && sign !== direction) return false;
    direction = sign;
  }
  return true;
}

describe('Feature: expedition-core property tests', () => {
  it('Feature: expedition-core, Property 1: replay has the live state hash for random command and pose sequences', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(fc.tuple(fc.boolean(), fc.integer({ min: -50, max: 150 }), fc.integer({ min: -50, max: 150 })), { maxLength: 12 }),
      async (steps) => {
        const store = createMemoryLogStore();
        const created = await createExpeditionEngine({ matchConfig: randomConfig, zoneConfig: zones, modules: [randomModule], log: store });
        if (!created.ok) throw new Error(created.error.message);
        for (const [draw, x, z] of steps) {
          if (draw) expect(created.value.submit({ type: 'random/draw', actor: 'p1', payload: {} })).toBeNull();
          await created.value.tick([pose(x, z)]);
        }
        const reader = store.reader();
        const rebuilt = await replay(reader, { zoneConfig: zones, modules: [randomModule] });
        expect(rebuilt.ok).toBe(true);
        if (rebuilt.ok) expect(created.value.stateHash()).toBe(stateHash(rebuilt.value));
      },
    ), { numRuns: 100 });
  });

  it('Feature: expedition-core, Property 2: verify accepts every live random command and pose sequence', async () => {
    await fc.assert(fc.asyncProperty(
      fc.array(fc.tuple(fc.boolean(), fc.integer({ min: -50, max: 150 }), fc.integer({ min: -50, max: 150 })), { maxLength: 12 }),
      async (steps) => {
        const store = createMemoryLogStore();
        const created = await createExpeditionEngine({ matchConfig: randomConfig, zoneConfig: zones, modules: [randomModule], log: store });
        if (!created.ok) throw new Error(created.error.message);
        for (const [draw, x, z] of steps) {
          if (draw) created.value.submit({ type: 'random/draw', actor: 'p1', payload: {} });
          await created.value.tick([pose(x, z)]);
        }
        expect((await verify(store.reader(), { zoneConfig: zones, modules: [randomModule] })).ok).toBe(true);
      },
    ), { numRuns: 100 });
  });

  it('Feature: expedition-core, Property 3: rejected commands never appear in the event log', async () => {
    await fc.assert(fc.asyncProperty(fc.array(fc.integer({ min: -1000, max: 1000 }), { maxLength: 20 }), async (values) => {
      const store = createMemoryLogStore();
      const created = await createExpeditionEngine({ matchConfig: randomConfig, zoneConfig: zones, modules: [randomModule], log: store });
      if (!created.ok) throw new Error(created.error.message);
      for (const value of values) expect(created.value.submit({ type: 'random/draw', actor: 'missing', payload: { value } })).not.toBeNull();
      await created.value.tick([pose(1, 1)]);
      for await (const record of store.reader().records()) expect(record.commands).toEqual([]);
    }), { numRuns: 100 });
  });

  it('Feature: expedition-core, Property 4: integer payloads are accepted and fractions are rejected', () => {
    fc.assert(fc.property(fc.integer({ min: -1000000, max: 1000000 }), (value) => {
      expect(() => assertRuleInts({ value })).not.toThrow();
      expect(() => assertRuleInts({ value: value + 0.5 })).toThrow();
    }), { numRuns: 100 });
  });

  it('Feature: expedition-core, Property 6: registry rejects duplicate ids, missing dependencies, cycles, and duplicate event declarations', () => {
    fc.assert(fc.property(fc.constantFrom('duplicate-id', 'missing-dependency', 'cycle', 'duplicate-event'), (kind) => {
      const modules = kind === 'duplicate-id' || kind === 'duplicate-event'
        ? [{ ...moduleBase, id: 'alpha', dependsOn: [], reducers: { changed: (state) => state } }, { ...moduleBase, id: 'alpha', dependsOn: [], reducers: { changed: (state) => state } }]
        : kind === 'missing-dependency'
          ? [{ ...moduleBase, id: 'alpha', dependsOn: ['missing'] }]
          : [{ ...moduleBase, id: 'alpha', dependsOn: ['beta'] }, { ...moduleBase, id: 'beta', dependsOn: ['alpha'] }];
      expect(buildModuleGraph(modules).ok).toBe(false);
    }), { numRuns: 100 });
  });

  it('Feature: expedition-core, Property 7: point-in-polygon agrees with an independent reference for random simple polygons', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 100 }), fc.integer({ min: -100, max: 100 }), fc.integer({ min: 1, max: 100 }),
      fc.integer({ min: -200, max: 200 }), fc.integer({ min: -200, max: 200 }),
      (width, apexX, apexZ, x, z) => {
        const polygon = [[0, 0], [width, 0], [apexX, apexZ]];
        const point = [x, z];
        expect(pointInPolygon(point, polygon)).toBe(referencePointInConvexPolygon(point, polygon));
      },
    ), { numRuns: 100 });
  });

  it('Feature: expedition-core, Property 8: module RNG streams remain independent', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 100 }), fc.integer({ min: 0, max: 100 }), (seed, draws) => {
      const alpha = createModuleRng(seed, 'alpha');
      const beta = createModuleRng(seed, 'beta');
      const expectedBeta = createModuleRng(seed, 'beta');
      for (let index = 0; index < draws; index += 1) alpha.nextInt(0, 1000);
      expect(beta.nextInt(0, 1000)).toBe(expectedBeta.nextInt(0, 1000));
    }), { numRuns: 100 });
  });
});
