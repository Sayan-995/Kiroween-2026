import { describe, expect, it } from 'vitest';
import { createExpeditionEngine, createMemoryLogStore } from '../dist/index.js';

const zones = { formatVersion: 1, zones: [
  { id: 'shipwreck-cove', name: 'Shipwreck Cove', polygon: [[0, 0], [10, 0], [10, 10]], points: [{ id: 'spawn', at: [1, 0, 1] }, { id: 'camp', at: [2, 0, 2] }] },
  ...['tidal-shrine', 'jungle-observatory', 'cliff-settlement', 'true-vault', 'decoy-vault'].map((id, index) => {
    const value = index + 1;
    return { id, name: `Zone ${value}`, polygon: [[value * 20, 0], [value * 20 + 10, 0], [value * 20 + 10, 10]], points: [] };
  }),
] };
const config = { seed: 1, partySize: 4, party: [1, 2, 3, 4].map((value) => ({ id: `p${value}`, kind: 'human', role: 'unassigned' })), modules: [], zoneConfigVersion: 1 };

describe('expedition benchmark', () => {
  it('reports the 3,600-tick four-member zero-module average', async () => {
    const engine = await createExpeditionEngine({ matchConfig: config, zoneConfig: zones, modules: [], log: createMemoryLogStore() });
    if (!engine.ok) throw new Error(engine.error.message);
    const poses = config.party.map((member) => ({ member: member.id, feet: { x: 1, y: 0, z: 1 }, yaw: 0, grounded: true, speedCmPerS: 0, sprint: false, slowWalk: false }));
    const started = process.hrtime.bigint();
    for (let tick = 0; tick < 3600; tick += 1) await engine.value.tick(poses);
    const average = Number(process.hrtime.bigint() - started) / 3600 / 1_000_000;
    console.info(`expedition benchmark: ${average.toFixed(4)} ms/tick`);
    expect(average).toBeLessThan(0.5);
  });
});
