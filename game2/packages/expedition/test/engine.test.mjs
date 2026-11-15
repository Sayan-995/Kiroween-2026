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
const pose = { member: 'p1', feet: { x: 1, y: 0, z: 1 }, yaw: 0, grounded: true, speedCmPerS: 0, sprint: false, slowWalk: false };

describe('expedition engine', () => {
  it('validates config fields before creating a match', async () => {
    const result = await createExpeditionEngine({ matchConfig: { ...config, partySize: 2 }, zoneConfig: zones, modules: [counter], log: createMemoryLogStore() });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.message).toContain('partySize');
  });
  it('logs accepted commands only and emits zone transitions', async () => {
    const log = createMemoryLogStore();
    const created = await createExpeditionEngine({ matchConfig: config, zoneConfig: zones, modules: [counter], log });
    if (!created.ok) throw new Error(created.error.message);
    expect(created.value.submit({ type: 'counter/increment', actor: 'missing', payload: {} }).code).toBe('UNKNOWN_ACTOR');
    expect(created.value.submit({ type: 'counter/increment', actor: 'p1', payload: {} })).toBeNull();
    const result = await created.value.tick([pose]);
    expect(result.record.commands).toHaveLength(1);
    expect(result.record.events.map((event) => event.type)).toContain('core/zone-entered');
    const records = [];
    for await (const record of log.reader().records()) records.push(record);
    expect(records[0].commands).toHaveLength(1);
  });
  it('makes current poses and the current tick available to systems', async () => {
    const observing = {
      id: 'observer', version: 1, dependsOn: [], initialState: () => ({}), commands: {},
      reducers: { observed: (state) => state },
      systems: [{
        name: 'observe', order: 0,
        run: (context) => [{ type: 'observer/observed', payload: { tick: context.tick, x: context.core.poses.p1.feet.x } }],
      }],
      observers: [],
    };
    const engine = await createExpeditionEngine({
      matchConfig: { ...config, modules: [{ id: 'observer', version: 1 }] },
      zoneConfig: zones,
      modules: [observing],
      log: createMemoryLogStore(),
    });
    if (!engine.ok) throw new Error(engine.error.message);
    const result = await engine.value.tick([{ ...pose, feet: { x: 7, y: 0, z: 1 } }]);
    expect(result.record.events.find((event) => event.type === 'observer/observed').payload).toEqual({ tick: 1, x: 7 });
  });
  it('does not create a match until its header is persisted', async () => {
    const log = { append: async () => { throw new Error('header unavailable'); }, reader: () => { throw new Error('not reached'); } };
    const result = await createExpeditionEngine({ matchConfig: config, zoneConfig: zones, modules: [counter], log });
    expect(result).toMatchObject({ ok: false, error: { code: 'LOG_PERSISTENCE', message: 'header unavailable' } });
  });
  it('does not advance state or present a tick after persistence fails', async () => {
    let appends = 0;
    const memory = createMemoryLogStore();
    const log = {
      append: async (entry) => {
        appends += 1;
        if (appends > 1) throw new Error('record unavailable');
        await memory.append(entry);
      },
      reader: () => memory.reader(),
    };
    const created = await createExpeditionEngine({ matchConfig: config, zoneConfig: zones, modules: [counter], log });
    if (!created.ok) throw new Error(created.error.message);
    await expect(created.value.tick([pose])).rejects.toThrow('record unavailable');
    expect(created.value.state.core.tick).toBe(0);
    expect(created.value.stopped).toMatchObject({ code: 'LOG_PERSISTENCE' });
    const records = [];
    for await (const record of memory.reader().records()) records.push(record);
    expect(records).toHaveLength(0);
  });
});
