import { describe, expect, it } from 'vitest';
import { createExpeditionEngine, createMemoryLogStore } from '../dist/index.js';

const zones = { formatVersion: 1, zones: [
  { id: 'shipwreck-cove', name: 'Shipwreck Cove', polygon: [[0, 0], [10, 0], [10, 10]], points: [{ id: 'spawn', at: [1, 0, 1] }, { id: 'camp', at: [2, 0, 2] }] },
  ...['tidal-shrine', 'jungle-observatory', 'cliff-settlement', 'true-vault', 'decoy-vault'].map((id, index) => {
    const value = index + 1;
    return { id, name: `Zone ${value}`, polygon: [[value * 20, 0], [value * 20 + 10, 0], [value * 20 + 10, 10]], points: [] };
  }),
] };
const config = { seed: 7, partySize: 1, party: [{ id: 'p1', kind: 'human', role: 'unassigned' }], modules: [{ id: 'counter', version: 1 }], zoneConfigVersion: 1 };
const counter = { id: 'counter', version: 1, dependsOn: [], initialState: () => ({ count: 0 }), commands: { increment: { validate: () => null, toEvents: () => [{ type: 'counter/incremented', payload: { amount: 1 } }] } }, reducers: { incremented: (state, event) => ({ count: state.count + event.payload.amount }) }, systems: [], observers: [] };

describe('expedition engine', () => {
  it('validates config fields before creating a match', () => {
    const result = createExpeditionEngine({ matchConfig: { ...config, partySize: 2 }, zoneConfig: zones, modules: [counter], log: createMemoryLogStore() });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain('partySize');
  });
  it('logs accepted commands only and emits zone transitions', async () => {
    const log = createMemoryLogStore();
    const created = createExpeditionEngine({ matchConfig: config, zoneConfig: zones, modules: [counter], log });
    if (!created.ok) throw new Error(created.error.message);
    expect(created.value.submit({ type: 'counter/increment', actor: 'missing', payload: {} }).code).toBe('UNKNOWN_ACTOR');
    expect(created.value.submit({ type: 'counter/increment', actor: 'p1', payload: {} })).toBeNull();
    const result = created.value.tick([{ member: 'p1', feet: { x: 1, y: 0, z: 1 }, yaw: 0, grounded: true, speedCmPerS: 0, sprint: false, slowWalk: false }]);
    expect(result.record.commands).toHaveLength(1);
    expect(result.record.events.map((event) => event.type)).toContain('core/zone-entered');
    const records = [];
    for await (const record of log.reader().records()) records.push(record);
    expect(records[0].commands).toHaveLength(1);
  });
  it('makes current poses and the current tick available to systems', () => {
    const observing = {
      id: 'observer', version: 1, dependsOn: [], initialState: () => ({}), commands: {},
      reducers: { observed: (state) => state },
      systems: [{
        name: 'observe', order: 0,
        run: (context) => [{ type: 'observer/observed', payload: { tick: context.tick, x: context.core.poses.p1.feet.x } }],
      }],
      observers: [],
    };
    const engine = createExpeditionEngine({
      matchConfig: { ...config, modules: [{ id: 'observer', version: 1 }] },
      zoneConfig: zones,
      modules: [observing],
      log: createMemoryLogStore(),
    });
    if (!engine.ok) throw new Error(engine.error.message);
    const result = engine.value.tick([{ member: 'p1', feet: { x: 7, y: 0, z: 1 }, yaw: 0, grounded: true, speedCmPerS: 0, sprint: false, slowWalk: false }]);
    expect(result.record.events.find((event) => event.type === 'observer/observed').payload).toEqual({ tick: 1, x: 7 });
  });
});
