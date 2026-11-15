import { describe, expect, it } from 'vitest';
import { createExpeditionEngine, createMemoryLogStore, replay, verify } from '../dist/index.js';

const zones = { formatVersion: 1, zones: [
  { id: 'shipwreck-cove', name: 'Shipwreck Cove', polygon: [[0, 0], [10, 0], [10, 10]], points: [{ id: 'spawn', at: [1, 0, 1] }, { id: 'camp', at: [2, 0, 2] }] },
  ...['tidal-shrine', 'jungle-observatory', 'cliff-settlement', 'true-vault', 'decoy-vault'].map((id, index) => {
    const value = index + 1;
    return { id, name: `Zone ${value}`, polygon: [[value * 20, 0], [value * 20 + 10, 0], [value * 20 + 10, 10]], points: [] };
  }),
] };
const module = { id: 'test', version: 1, dependsOn: [], initialState: () => ({ total: 0 }), commands: { add: { validate: () => null, toEvents: () => [{ type: 'test/added', payload: { amount: 1 } }] } }, reducers: { added: (state, event) => ({ total: state.total + event.payload.amount }) }, systems: [], observers: [] };
const config = { seed: 3, partySize: 1, party: [{ id: 'p1', kind: 'human', role: 'unassigned' }], modules: [{ id: 'test', version: 1 }], zoneConfigVersion: 1 };

describe('event log replay', () => {
  it('replays and verifies a live log', async () => {
    const store = createMemoryLogStore();
    const engine = await createExpeditionEngine({ matchConfig: config, zoneConfig: zones, modules: [module], log: store });
    if (!engine.ok) throw new Error(engine.error.message);
    engine.value.submit({ type: 'test/add', actor: 'p1', payload: {} });
    await engine.value.tick([{ member: 'p1', feet: { x: 1, y: 0, z: 1 }, yaw: 0, grounded: true, speedCmPerS: 0, sprint: false, slowWalk: false }]);
    const reader = store.reader();
    const rebuilt = await replay(reader, { zoneConfig: zones, modules: [module] });
    expect(rebuilt.ok && rebuilt.value.core.tick).toBe(1);
    expect((await verify(reader, { zoneConfig: zones, modules: [module] })).ok).toBe(true);
  });
});
