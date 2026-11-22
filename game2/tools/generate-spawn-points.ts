// Finds open, walkable ground on the terrain and writes config/spawn-points.json (integer centimetres).
// Usage: pnpm spawn-points    (needs `pnpm assets:prepare` to have run, so the collision file exists)
// The output is stable: the same terrain gives the same file.
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRapierWorldFactory } from '@game2/physics-rapier';
import { DEFAULT_MOVEMENT_CONFIG, resolveSpawn } from '@game2/sim';
import { readCollisionFile } from '@game2/terrain-assets';
import type { ByteSource, Vec3 } from '@game2/contracts';

const GRID_STEP = 10;
const EDGE_MARGIN = 12;
const WANTED = 24;
const MIN_SPACING = 24;
const MIN_NORMAL_Y = 0.9;
const CLEAR_RADIUS = 3;
/** The big flat areas at about 4.05 m look like the water plane of the map; spawn on land above it. */
const MIN_GROUND_Y = 4.3;
/** Heights of the probe rays above the feet: knee and chest. */
const PROBE_HEIGHTS = [0.5, 1.2] as const;
const PROBE_DIRECTIONS = 8;

const here = dirname(fileURLToPath(import.meta.url));
const game2 = resolve(here, '..');
const terrainDir = join(game2, 'packages', 'client-web', 'public', 'assets', 'terrain');

const bytes: ByteSource = { read: async (name) => new Uint8Array(await readFile(join(terrainDir, name))) };
const file = await readCollisionFile(bytes, 'terrain.collision.json');
if (!file.ok) throw new Error(`collision file: ${file.error.field}: ${file.error.message} (run "pnpm assets:prepare" first)`);
const { mesh } = file.value;
const created = await createRapierWorldFactory().create(mesh);
if (!created.ok) throw new Error(`physics: ${created.error.message}`);
const world = created.value;
const movement = DEFAULT_MOVEMENT_CONFIG;
const { bounds } = mesh;

interface Candidate {
  readonly x: number;
  readonly z: number;
  readonly y: number;
}

function isOpen(feet: Vec3): boolean {
  for (const height of PROBE_HEIGHTS) {
    for (let i = 0; i < PROBE_DIRECTIONS; i += 1) {
      const angle = (i / PROBE_DIRECTIONS) * Math.PI * 2;
      const direction = { x: Math.cos(angle), y: 0, z: Math.sin(angle) };
      if (world.raycast({ x: feet.x, y: feet.y + height, z: feet.z }, direction, CLEAR_RADIUS) !== null) return false;
    }
  }
  return true;
}

const candidates: Candidate[] = [];
for (let x = Math.ceil((bounds.min.x + EDGE_MARGIN) / GRID_STEP) * GRID_STEP; x <= bounds.max.x - EDGE_MARGIN; x += GRID_STEP) {
  for (let z = Math.ceil((bounds.min.z + EDGE_MARGIN) / GRID_STEP) * GRID_STEP; z <= bounds.max.z - EDGE_MARGIN; z += GRID_STEP) {
    const ground = world.raycast({ x, y: bounds.max.y + 1, z }, { x: 0, y: -1, z: 0 }, bounds.max.y - bounds.min.y + 2);
    if (ground === null || ground.normal.y < MIN_NORMAL_Y) continue;
    const spawn = resolveSpawn(world, bounds, { x, z }, movement);
    if (!spawn.ok || spawn.value.y < MIN_GROUND_Y || !isOpen(spawn.value)) continue;
    candidates.push({ x, z, y: spawn.value.y });
  }
}
if (candidates.length === 0) throw new Error('no open ground found');

// Farthest-point sampling from the old spawn point, so the list covers the map evenly. Ties go to the smaller x, then z.
const start = JSON.parse(await readFile(join(game2, 'config', 'spawn.json'), 'utf8')) as { x: number; z: number };
const distance = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const first = [...candidates].sort((a, b) => distance(a, start) - distance(b, start) || a.x - b.x || a.z - b.z)[0]!;
const chosen: Candidate[] = [first];
while (chosen.length < WANTED) {
  let best: Candidate | undefined;
  let bestGap = -1;
  for (const c of candidates) {
    const gap = Math.min(...chosen.map((s) => distance(c, s)));
    if (gap > bestGap || (gap === bestGap && best !== undefined && (c.x < best.x || (c.x === best.x && c.z < best.z)))) {
      best = c;
      bestGap = gap;
    }
  }
  if (best === undefined || bestGap < MIN_SPACING) break;
  chosen.push(best);
}
chosen.sort((a, b) => a.x - b.x || a.z - b.z);

const output = { formatVersion: 1, points: chosen.map((c) => ({ x: Math.round(c.x * 100), z: Math.round(c.z * 100) })) };
await writeFile(join(game2, 'config', 'spawn-points.json'), `${JSON.stringify(output, null, 2)}\n`);
console.log(`${candidates.length} open cells, ${chosen.length} spawn points written to config/spawn-points.json`);
for (const c of chosen) console.log(`  x ${c.x}  z ${c.z}  ground y ${c.y.toFixed(2)}`);
world.dispose();
