import { validateZoneConfig, zoneConfigSha256 } from '@game2/expedition';
import { createRapierWorldFactory } from '@game2/physics-rapier';
import { resolveMovementConfig, resolveSpawn } from '@game2/sim';
import { readCollisionFile } from '@game2/terrain-assets';
import type { PhysicsWorld, Vec3, ZoneConfig } from '@game2/contracts';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const GRID_METRES = 4;
const HAVEN_BOUNDS = { minX: 14, maxX: 41, minZ: 18, maxZ: 38 } as const;
const REQUIRED_ZONE_IDS = new Set([
  'shipwreck-cove',
  'tidal-shrine',
  'jungle-observatory',
  'cliff-settlement',
  'true-vault',
  'decoy-vault',
]);

interface GroundCandidate {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly edgeDistance: number;
  readonly havenDistance: number;
}

interface CandidateCluster {
  readonly heightBand: number;
  readonly count: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly edgeDistance: number;
  readonly havenDistance: number;
}

interface ZoneProposal {
  readonly id: string;
  readonly name: string;
  readonly target: readonly [number, number];
  readonly halfWidth: number;
  readonly halfDepth: number;
}

const ZONE_PROPOSALS: readonly ZoneProposal[] = [
  { id: 'shipwreck-cove', name: 'Shipwreck Cove', target: [60, 30], halfWidth: 20, halfDepth: 18 },
  { id: 'tidal-shrine', name: 'Tidal Shrine', target: [-160, -120], halfWidth: 16, halfDepth: 16 },
  { id: 'jungle-observatory', name: 'Jungle Observatory', target: [-100, -20], halfWidth: 16, halfDepth: 16 },
  { id: 'cliff-settlement', name: 'Cliff Settlement', target: [28, 28], halfWidth: 18, halfDepth: 16 },
  { id: 'true-vault', name: 'True Vault', target: [120, -80], halfWidth: 16, halfDepth: 16 },
  { id: 'decoy-vault', name: 'Decoy Vault', target: [-40, 120], halfWidth: 16, halfDepth: 16 },
];

const here = dirname(fileURLToPath(import.meta.url));
const game2 = resolve(here, '..');
const terrainDirectory = join(game2, 'packages', 'client-web', 'public', 'assets', 'terrain');

function distanceToRange(value: number, min: number, max: number): number {
  if (value < min) return min - value;
  if (value > max) return value - max;
  return 0;
}

function distanceToHaven(x: number, z: number): number {
  return Math.hypot(distanceToRange(x, HAVEN_BOUNDS.minX, HAVEN_BOUNDS.maxX), distanceToRange(z, HAVEN_BOUNDS.minZ, HAVEN_BOUNDS.maxZ));
}

function findContainingZone(config: ZoneConfig, id: string): ZoneConfig['zones'][number] | undefined {
  return config.zones.find((zone) => zone.id === id);
}

function havenIsContained(config: ZoneConfig): boolean {
  const zone = findContainingZone(config, 'cliff-settlement');
  if (zone === undefined) return false;
  const [first] = zone.polygon;
  if (first === undefined) return false;
  const points = [
    [HAVEN_BOUNDS.minX * 100, HAVEN_BOUNDS.minZ * 100],
    [HAVEN_BOUNDS.minX * 100, HAVEN_BOUNDS.maxZ * 100],
    [HAVEN_BOUNDS.maxX * 100, HAVEN_BOUNDS.minZ * 100],
    [HAVEN_BOUNDS.maxX * 100, HAVEN_BOUNDS.maxZ * 100],
  ] as const;
  const contains = (point: readonly [number, number]): boolean => {
    let inside = false;
    for (let index = 0; index < zone.polygon.length; index += 1) {
      const current = zone.polygon[index];
      const previous = zone.polygon[(index + zone.polygon.length - 1) % zone.polygon.length];
      if (current === undefined || previous === undefined) return false;
      const crosses = (current[1] > point[1]) !== (previous[1] > point[1]);
      if (crosses && point[0] < ((previous[0] - current[0]) * (point[1] - current[1])) / (previous[1] - current[1]) + current[0]) inside = !inside;
    }
    return inside;
  };
  return points.every(contains);
}

function clusterCandidates(candidates: readonly GroundCandidate[]): readonly CandidateCluster[] {
  const groups = new Map<number, GroundCandidate[]>();
  for (const candidate of candidates) {
    const band = Math.floor(candidate.y / 10) * 10;
    const grouped = groups.get(band);
    if (grouped === undefined) groups.set(band, [candidate]);
    else grouped.push(candidate);
  }
  return [...groups.entries()]
    .map(([heightBand, points]) => {
      const count = points.length;
      const totals = points.reduce(
        (total, point) => ({
          x: total.x + point.x,
          y: total.y + point.y,
          z: total.z + point.z,
          edgeDistance: total.edgeDistance + point.edgeDistance,
          havenDistance: total.havenDistance + point.havenDistance,
        }),
        { x: 0, y: 0, z: 0, edgeDistance: 0, havenDistance: 0 },
      );
      return {
        heightBand,
        count,
        x: totals.x / count,
        y: totals.y / count,
        z: totals.z / count,
        edgeDistance: totals.edgeDistance / count,
        havenDistance: totals.havenDistance / count,
      };
    })
    .sort((left, right) => left.heightBand - right.heightBand);
}

function reportCandidates(candidates: readonly GroundCandidate[]): void {
  console.log(`walkable 4m grid hits: ${candidates.length}`);
  console.log('height band | hits | centre (x, y, z) | edge distance | Haven_3 distance');
  for (const cluster of clusterCandidates(candidates)) {
    console.log(
      `${cluster.heightBand.toString().padStart(11)} | ${cluster.count.toString().padStart(4)} | (${cluster.x.toFixed(1)}, ${cluster.y.toFixed(1)}, ${cluster.z.toFixed(1)}) | ${cluster.edgeDistance.toFixed(1).padStart(13)} | ${cluster.havenDistance.toFixed(1).padStart(16)}`,
    );
  }

  const coastal = [...candidates].sort((left, right) => left.edgeDistance - right.edgeDistance || left.y - right.y).slice(0, 12);
  const haven = [...candidates].sort((left, right) => left.havenDistance - right.havenDistance || left.y - right.y).slice(0, 12);
  const high = [...candidates].sort((left, right) => right.y - left.y || right.edgeDistance - left.edgeDistance).slice(0, 12);
  const format = (candidate: GroundCandidate): string => `(${candidate.x.toFixed(0)}, ${candidate.y.toFixed(1)}, ${candidate.z.toFixed(0)}; edge ${candidate.edgeDistance.toFixed(0)}, haven ${candidate.havenDistance.toFixed(0)})`;
  console.log(`coastal candidates: ${coastal.map(format).join(' ')}`);
  console.log(`Haven_3 candidates: ${haven.map(format).join(' ')}`);
  console.log(`high-ground candidates: ${high.map(format).join(' ')}`);
}

function reportProposals(
  candidates: readonly GroundCandidate[],
  world: PhysicsWorld,
  bounds: Parameters<typeof resolveSpawn>[1],
  movement: Parameters<typeof resolveSpawn>[3],
): void {
  console.log('proposed zones (metres; convert every coordinate to centimetres for approved zones.json):');
  console.log('id | ground-resolved POI | proposed polygon [x,z]');
  for (const proposal of ZONE_PROPOSALS) {
    const nearest = [...candidates]
      .sort((left, right) => Math.hypot(left.x - proposal.target[0], left.z - proposal.target[1]) - Math.hypot(right.x - proposal.target[0], right.z - proposal.target[1]))
      .find((candidate) => resolveSpawn(world, bounds, candidate, movement).ok);
    if (nearest === undefined) throw new Error(`No ground-resolved candidate found for ${proposal.id}`);
    const polygon = proposal.id === 'cliff-settlement'
      ? [[10, 14], [45, 14], [45, 42], [10, 42]]
      : [
          [nearest.x - proposal.halfWidth, nearest.z - proposal.halfDepth],
          [nearest.x + proposal.halfWidth, nearest.z - proposal.halfDepth],
          [nearest.x + proposal.halfWidth, nearest.z + proposal.halfDepth],
          [nearest.x - proposal.halfWidth, nearest.z + proposal.halfDepth],
        ];
    console.log(`${proposal.id} | (${nearest.x.toFixed(0)}, ${nearest.y.toFixed(1)}, ${nearest.z.toFixed(0)}) | ${JSON.stringify(polygon)}`);
  }
}

async function loadZoneConfig(path: string): Promise<{ readonly config: ZoneConfig; readonly bytes: Uint8Array }> {
  const bytes = new Uint8Array(await readFile(path));
  const parsed = validateZoneConfig(JSON.parse(new TextDecoder().decode(bytes)) as unknown);
  if (!parsed.ok) throw new Error(parsed.error.message);
  if (parsed.value.zones.length !== REQUIRED_ZONE_IDS.size || parsed.value.zones.some((zone) => !REQUIRED_ZONE_IDS.has(zone.id))) {
    throw new Error('Zone config must define exactly shipwreck-cove, tidal-shrine, jungle-observatory, cliff-settlement, true-vault and decoy-vault');
  }
  if (!havenIsContained(parsed.value)) throw new Error('cliff-settlement must contain Haven_3 bounds X 14..41, Z 18..38');
  return { config: parsed.value, bytes };
}

function checkPoints(world: PhysicsWorld, config: ZoneConfig, bounds: Parameters<typeof resolveSpawn>[1], movement: Parameters<typeof resolveSpawn>[3]): void {
  for (const zone of config.zones) {
    for (const point of zone.points) {
      if (point.elevated === true) {
        console.log(`${zone.id}/${point.id}: elevated (ground resolution intentionally skipped)`);
        continue;
      }
      const resolved = resolveSpawn(world, bounds, { x: point.at.x / 100, z: point.at.z / 100 }, movement);
      if (!resolved.ok) throw new Error(`${zone.id}/${point.id}: ${resolved.error.code}: ${resolved.error.message}`);
      console.log(`${zone.id}/${point.id}: resolves at (${resolved.value.x.toFixed(2)}, ${resolved.value.y.toFixed(2)}, ${resolved.value.z.toFixed(2)})`);
    }
  }
}

const checkPath = process.argv[2] === '--check' ? process.argv[3] : undefined;
if (process.argv[2] !== undefined && checkPath === undefined) throw new Error('Usage: pnpm zones:choose [-- --check <zones.json>]');

const movementResult = resolveMovementConfig(undefined);
if (!movementResult.ok) throw new Error(`Invalid movement config: ${movementResult.error.map((error) => `${error.key}: ${error.message}`).join('; ')}`);
const collision = await readCollisionFile(
  { read: async (name) => new Uint8Array(await readFile(join(terrainDirectory, name))) },
  'terrain.collision.json',
);
if (!collision.ok) throw new Error(`${collision.error.field}: ${collision.error.message}`);
const created = await createRapierWorldFactory().create(collision.value.mesh);
if (!created.ok) throw new Error(created.error.message);
const world = created.value;

try {
  if (checkPath !== undefined) {
    const checked = await loadZoneConfig(resolve(game2, checkPath));
    console.log(`zones format=${checked.config.formatVersion} sha256=${zoneConfigSha256(checked.bytes)}`);
    checkPoints(world, checked.config, collision.value.mesh.bounds, movementResult.value);
    console.log('Zone config ground-resolution check passed.');
  } else {
    const candidates: GroundCandidate[] = [];
    const { bounds } = collision.value.mesh;
    const minimumNormalY = Math.cos((movementResult.value.maxSlopeClimbAngleDeg * Math.PI) / 180);
    for (let x = Math.ceil(bounds.min.x / GRID_METRES) * GRID_METRES; x <= bounds.max.x; x += GRID_METRES) {
      for (let z = Math.ceil(bounds.min.z / GRID_METRES) * GRID_METRES; z <= bounds.max.z; z += GRID_METRES) {
        const hit = world.raycast({ x, y: bounds.max.y + 1, z }, { x: 0, y: -1, z: 0 }, bounds.max.y - bounds.min.y + 2);
        if (hit === null || hit.normal.y < minimumNormalY) continue;
        candidates.push({
          x,
          y: hit.point.y,
          z,
          edgeDistance: Math.min(x - bounds.min.x, bounds.max.x - x, z - bounds.min.z, bounds.max.z - z),
          havenDistance: distanceToHaven(x, z),
        });
      }
    }
    reportCandidates(candidates);
    reportProposals(candidates, world, bounds, movementResult.value);
  }
} finally {
  world.dispose();
}
