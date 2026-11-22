// Spike (task 2): checks the Rapier character controller on the real terrain, headless.
// Usage: pnpm spike [plain|fix-internal-edges|fix-internal-edges-two-sided]
// Needs `pnpm build` and `pnpm assets:prepare` first.
import { createRapierWorldFactory } from '@game2/physics-rapier';
import type { TrimeshMode } from '@game2/physics-rapier';
import { createPlayerSim, resolveMovementConfig, resolveSpawn } from '@game2/sim';
import { readCollisionFile } from '@game2/terrain-assets';
import type { InputFrame, PhysicsWorld, PlayerState, Vec3 } from '@game2/contracts';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { uniformInt } from 'pure-rand/distribution/uniformInt';
import { xoroshiro128plus } from 'pure-rand/generator/xoroshiro128plus';

const here = dirname(fileURLToPath(import.meta.url));
const dir = resolve(here, '..', 'packages', 'client-web', 'public', 'assets', 'terrain');
const mode = (process.argv[2] ?? 'plain') as TrimeshMode;

const config = (() => {
  const r = resolveMovementConfig(undefined);
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  return r.value;
})();
const dt = 1 / config.fixedStepHz;

const file = await readCollisionFile({ read: async (name) => new Uint8Array(await readFile(join(dir, name))) }, 'terrain.collision.json');
if (!file.ok) throw new Error(`${file.error.field}: ${file.error.message}`);
const { mesh, manifest } = file.value;

const t0 = performance.now();
const created = await createRapierWorldFactory({ trimeshMode: mode }).create(mesh);
if (!created.ok) throw new Error(created.error.message);
const world: PhysicsWorld = created.value;
console.log(`mode=${mode} triangles=${manifest.triangleCount} build=${(performance.now() - t0).toFixed(0)} ms rss=${(process.memoryUsage().rss / 1048576).toFixed(0)} MB`);

const frame = (moveX: -1 | 0 | 1, moveZ: -1 | 0 | 1, jump: boolean, yaw: number): InputFrame => ({ moveX, moveZ, jump, yaw, sprint: false, aim: false, fire: false, reload: false });
const IDLE = frame(0, 0, false, 0);
const fmt = (v: Vec3): string => `(${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`;

function groundAt(x: number, z: number): Vec3 | undefined {
  const r = resolveSpawn(world, mesh.bounds, { x, z }, config);
  return r.ok ? r.value : undefined;
}
function newSim(spawn: Vec3) {
  return createPlayerSim({ world, config, spawn, bounds: mesh.bounds });
}

// ---- 1. Spawn candidates: flat, open ground near the middle of the map ----
interface Candidate { readonly at: Vec3; readonly score: number }
const candidates: Candidate[] = [];
for (let x = -150; x <= 150; x += 10) {
  for (let z = -150; z <= 150; z += 10) {
    const g = groundAt(x, z);
    if (g === undefined) continue;
    const hit = world.raycast({ x, y: mesh.bounds.max.y + 1, z }, { x: 0, y: -1, z: 0 }, 200);
    if (hit === null || hit.normal.y < 0.98) continue;
    // Flat in a 4 m ring, and nothing within 6 m in 8 horizontal directions.
    let flat = true;
    for (const [dx, dz] of [[4, 0], [-4, 0], [0, 4], [0, -4]] as const) {
      const n = groundAt(x + dx, z + dz);
      if (n === undefined || Math.abs(n.y - g.y) > 0.15) flat = false;
    }
    if (!flat) continue;
    let open = true;
    for (let k = 0; k < 8; k += 1) {
      const a = (k * Math.PI) / 4;
      const h = world.raycast({ x, y: g.y + 1, z }, { x: Math.cos(a), y: 0, z: Math.sin(a) }, 6);
      if (h !== null) open = false;
    }
    if (!open) continue;
    candidates.push({ at: g, score: Math.hypot(x, z) });
  }
}
candidates.sort((a, b) => a.score - b.score);
console.log(`spawn candidates (nearest to origin first): ${candidates.slice(0, 6).map((c) => fmt(c.at)).join(' ')}`);
const spawn = candidates[0]?.at;
if (spawn === undefined) throw new Error('no flat spawn candidate found');
console.log(`chosen spawn x=${spawn.x} z=${spawn.z}`);

// ---- 2. Stand still for 2 s, then watch for creep for 10 s ----
{
  const sim = newSim(spawn);
  let s: PlayerState = sim.state;
  for (let i = 0; i < 120; i += 1) s = sim.step(IDLE);
  const yAt2s = s.position.y;
  let minY = yAt2s;
  let maxY = yAt2s;
  let ungrounded = 0;
  for (let i = 0; i < 600; i += 1) {
    s = sim.step(IDLE);
    minY = Math.min(minY, s.position.y);
    maxY = Math.max(maxY, s.position.y);
    if (!s.grounded) ungrounded += 1;
  }
  console.log(`stand: y@2s=${yAt2s.toFixed(4)} y@12s=${s.position.y.toFixed(4)} range=${(maxY - minY).toExponential(1)} ungroundedSteps=${ungrounded} (spawn y ${spawn.y.toFixed(3)})`);
}

// ---- 3. Jump apex ----
{
  const sim = newSim(spawn);
  for (let i = 0; i < 60; i += 1) sim.step(IDLE);
  const y0 = sim.state.position.y;
  let apex = y0;
  let s = sim.step(frame(0, 0, true, 0));
  let airSteps = 1;
  for (let i = 0; i < 200 && (!s.grounded || airSteps < 3); i += 1) {
    apex = Math.max(apex, s.position.y);
    s = sim.step(IDLE);
    airSteps += 1;
  }
  console.log(`jump: apex=${(apex - y0).toFixed(3)} m (expected ${config.jumpHeight}) airSteps=${airSteps} landedGrounded=${s.grounded}`);
}

// Invariants checked after every step (Requirements 8.1 and 8.6).
interface StepCheck { penetrations: number; crossings: number }
function checkStep(prev: PlayerState, s: PlayerState, acc: StepCheck): void {
  if (s.respawns !== prev.respawns) return;
  const feet = s.position;
  if (world.overlapsCapsule({ x: feet.x, y: feet.y + 0.02, z: feet.z }, config.capsuleRadius - 0.02, config.capsuleHeight - 0.04)) acc.penetrations += 1;
  const from = { x: prev.position.x, y: prev.position.y + config.capsuleHeight / 2, z: prev.position.z };
  const delta = { x: feet.x - prev.position.x, y: feet.y - prev.position.y, z: feet.z - prev.position.z };
  const len = Math.hypot(delta.x, delta.y, delta.z);
  if (len > 1e-6) {
    const hit = world.raycast(from, delta, len);
    if (hit !== null && hit.distance < len - 1e-3) acc.crossings += 1;
  }
}

// ---- 4. Walk at the Haven buildings from four sides, with and without jumping ----
{
  const cx = 27.5;
  const cz = 28;
  const starts: ReadonlyArray<readonly [string, number, number]> = [['west', 0, cz], ['east', 55, cz], ['south', cx, 5], ['north', cx, 50]];
  let bad = 0;
  for (const withJump of [false, true]) {
    for (const [name, sx, sz] of starts) {
      const g = groundAt(sx, sz);
      if (g === undefined) { console.log(`haven ${name}: no ground at start`); continue; }
      const sim = newSim(g);
      const yaw = Math.atan2(-(cx - sx), -(cz - sz));
      const acc: StepCheck = { penetrations: 0, crossings: 0 };
      let prev = sim.state;
      let maxY = g.y;
      for (let i = 0; i < 900; i += 1) {
        const s = sim.step(frame(0, 1, withJump && i % 30 === 0, yaw));
        checkStep(prev, s, acc);
        maxY = Math.max(maxY, s.position.y);
        prev = s;
      }
      bad += acc.penetrations + acc.crossings;
      console.log(`haven ${name}${withJump ? '+jump' : ''}: end=${fmt(prev.position)} maxY=${maxY.toFixed(1)} penetrations=${acc.penetrations} crossings=${acc.crossings} respawns=${prev.respawns}`);
    }
  }
  console.log(`haven: ${bad === 0 ? 'no penetration or crossing' : `${bad} VIOLATIONS`}`);
}

// ---- 5. Walls: find steep surfaces with horizontal rays, then walk and jump at them ----
{
  let tested = 0;
  let violations = 0;
  let climbed = 0;
  for (let x = -120; x <= 120 && tested < 16; x += 17) {
    for (let z = -120; z <= 120 && tested < 16; z += 19) {
      const g = groundAt(x, z);
      if (g === undefined) continue;
      for (let k = 0; k < 8; k += 1) {
        const a = (k * Math.PI) / 4;
        const dir = { x: Math.cos(a), y: 0, z: Math.sin(a) };
        const h = world.raycast({ x, y: g.y + 1, z }, dir, 4);
        if (h === null || h.normal.y > 0.3 || h.distance < 2) continue;
        const start = groundAt(x + dir.x * (h.distance - 1.5), z + dir.z * (h.distance - 1.5));
        if (start === undefined) continue;
        for (const withJump of [false, true]) {
          const sim = newSim(start);
          const yaw = Math.atan2(-dir.x, -dir.z);
          const acc: StepCheck = { penetrations: 0, crossings: 0 };
          let prev = sim.state;
          let maxRise = 0;
          for (let i = 0; i < 240; i += 1) {
            const s = sim.step(frame(0, 1, withJump && i % 20 === 0, yaw));
            checkStep(prev, s, acc);
            if (s.grounded) maxRise = Math.max(maxRise, s.position.y - start.y);
            prev = s;
          }
          violations += acc.penetrations + acc.crossings;
          if (maxRise > 1.5) climbed += 1;
          console.log(`wall@(${h.point.x.toFixed(1)}, ${h.point.z.toFixed(1)}) ny=${h.normal.y.toFixed(2)}${withJump ? ' +jump' : ''}: penetrations=${acc.penetrations} crossings=${acc.crossings} maxGroundedRise=${maxRise.toFixed(2)}`);
        }
        tested += 1;
        break;
      }
    }
  }
  console.log(`walls: tested=${tested} violations=${violations} groundedRiseAbove1.5m=${climbed}`);
}

// ---- 6. Random walks: penetration, crossing, speed, respawns ----
{
  const acc: StepCheck = { penetrations: 0, crossings: 0 };
  let maxSpeed = 0;
  let respawns = 0;
  let airborneSteps = 0;
  let steps = 0;
  const walks = 24;
  for (let seed = 1; seed <= walks; seed += 1) {
    const rng = xoroshiro128plus(seed);
    const x = uniformInt(rng, -140, 140);
    const z = uniformInt(rng, -140, 140);
    const g = groundAt(x, z);
    if (g === undefined) continue;
    const sim = newSim(g);
    let input = IDLE;
    let prev = sim.state;
    for (let i = 0; i < 1500; i += 1) {
      if (i % 30 === 0) {
        input = frame(uniformInt(rng, -1, 1) as -1 | 0 | 1, uniformInt(rng, -1, 1) as -1 | 0 | 1, false, uniformInt(rng, 0, 6283) / 1000);
      }
      const s = sim.step({ ...input, jump: uniformInt(rng, 0, 29) === 0 });
      steps += 1;
      if (!s.grounded) airborneSteps += 1;
      if (s.respawns !== prev.respawns) respawns += 1;
      else maxSpeed = Math.max(maxSpeed, Math.hypot(s.velocity.x, s.velocity.z));
      checkStep(prev, s, acc);
      prev = s;
    }
  }
  console.log(`random walks: steps=${steps} penetrations=${acc.penetrations} crossings=${acc.crossings} maxHorizontalSpeed=${maxSpeed.toFixed(2)} respawns=${respawns} airborne=${((100 * airborneSteps) / steps).toFixed(1)}%`);
}

// ---- 7. Determinism fingerprint (run twice, compare) ----
{
  const sim = newSim(spawn);
  const hash = createHash('sha256');
  const rng = xoroshiro128plus(42);
  let input = IDLE;
  for (let i = 0; i < 600; i += 1) {
    if (i % 20 === 0) input = frame(uniformInt(rng, -1, 1) as -1 | 0 | 1, uniformInt(rng, -1, 1) as -1 | 0 | 1, uniformInt(rng, 0, 4) === 0, uniformInt(rng, 0, 6283) / 1000);
    const s = sim.step(input);
    hash.update(`${s.position.x},${s.position.y},${s.position.z},${s.velocity.x},${s.velocity.y},${s.velocity.z},${s.grounded}|`);
  }
  console.log(`fingerprint=${hash.digest('hex').slice(0, 16)}`);
}

world.dispose();
