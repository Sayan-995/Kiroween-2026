import { validateZoneConfig } from '@game2/expedition';
import { createRapierWorldFactory } from '@game2/physics-rapier';
import { resolveMovementConfig, resolveSpawn } from '@game2/sim';
import { readCollisionFile } from '@game2/terrain-assets';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const terrainDirectory = fileURLToPath(new URL('../public/assets/terrain/', import.meta.url));
const zonesPath = fileURLToPath(new URL('../../../config/expedition/zones.json', import.meta.url));

describe('approved expedition zones on the real terrain', () => {
  it('resolves every non-elevated point of interest', async () => {
    const zonesInput = JSON.parse(await readFile(zonesPath, 'utf8')) as unknown;
    const zones = validateZoneConfig(zonesInput);
    expect(zones.ok).toBe(true);
    if (!zones.ok) throw new Error(zones.error.message);

    const movement = resolveMovementConfig(undefined);
    expect(movement.ok).toBe(true);
    if (!movement.ok) throw new Error(`Invalid movement config: ${movement.error.map((error) => `${error.key}: ${error.message}`).join('; ')}`);

    const collision = await readCollisionFile(
      { read: async (name) => new Uint8Array(await readFile(join(terrainDirectory, name))) },
      'terrain.collision.json',
    );
    expect(collision.ok).toBe(true);
    if (!collision.ok) throw new Error(`${collision.error.field}: ${collision.error.message}`);

    const created = await createRapierWorldFactory().create(collision.value.mesh);
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error(created.error.message);
    const world = created.value;

    try {
      for (const zone of zones.value.zones) {
        for (const point of zone.points) {
          if (point.elevated === true) continue;
          const resolved = resolveSpawn(world, collision.value.mesh.bounds, { x: point.at.x / 100, z: point.at.z / 100 }, movement.value);
          expect(resolved.ok, `${zone.id}/${point.id}`).toBe(true);
        }
      }
    } finally {
      world.dispose();
    }
  });
});
