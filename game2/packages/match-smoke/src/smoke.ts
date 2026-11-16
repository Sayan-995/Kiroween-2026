// Server smoke test: starts the real match server and drives it with real net clients over WebSockets.
// Not a test suite: it prints one PASS or FAIL line per check. Run: pnpm match-smoke
import { randomUUID } from 'node:crypto';
import type { MatchSession, PoseSample } from '@game2/contracts';
import { DEFAULT_NET_OPTIONS, DEFAULT_RULE_NUMBERS } from '@game2/match-app';
import type { MatchRules } from '@game2/match-app';
import { createMatchServer } from '@game2/match-server';
import { createDefaultHash, createNetClient, createTimerScheduler } from '@game2/net-client';
import { createMemoryLogStore } from '@syncengine/store';

const results: string[] = [];
const check = (name: string, ok: boolean, detail = ''): void => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === '' ? '' : `  (${detail})`}`);
};
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(cond: () => boolean, what: string, ms = 5000): Promise<void> {
  const started = Date.now();
  while (!cond()) {
    if (Date.now() - started > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(5);
  }
}

// Short delays so the run is quick. The room holds 3 players so "room full" can be checked.
const rules: MatchRules = {
  ...DEFAULT_RULE_NUMBERS,
  maxPlayers: 3,
  respawnDelayMs: 400,
  spawnProtectionMs: 200,
  spawnPoints: [
    { x: 0, z: 0 },
    { x: 1000, z: 0 },
    { x: 2000, z: 0 },
    { x: 3000, z: 0 },
  ],
};

const logLines: string[] = [];
const hash = createDefaultHash();
const server = createMatchServer({
  rules,
  server: { port: 0, maxRooms: 8 },
  clock: { now: () => Date.now() },
  hash,
  store: createMemoryLogStore(),
  host: '127.0.0.1',
  log: (line) => logLines.push(line),
});
const port = await server.start();
const url = `ws://127.0.0.1:${port}`;

const sessions: MatchSession[] = [];
function player(id: string, room: string, overrides: Partial<MatchRules> = {}, session = `s-${randomUUID().slice(0, 8)}`): MatchSession {
  const session$ = createNetClient({
    roomId: room,
    playerId: id,
    sessionId: session,
    serverUrl: url,
    rules: { ...rules, ...overrides },
    net: DEFAULT_NET_OPTIONS,
    hash,
    scheduler: createTimerScheduler(),
    now: () => performance.now(),
    newActionId: () => randomUUID(),
  });
  sessions.push(session$);
  session$.start();
  return session$;
}
const inRoom = (s: MatchSession, count: number): boolean => s.view().players.length === count && s.view().self !== undefined;
const pose = (x: number, respawns = 0): PoseSample => ({
  seq: 0,
  sentAtMs: performance.now(),
  position: { x, y: 4, z: 0 },
  velocity: { x: 1, y: 0, z: 0 },
  yaw: 0.5,
  pitch: 0.1,
  grounded: true,
  firing: false,
  reloading: false,
  respawns,
});

try {
  // 1. Joining.
  const alice = player('alice', 'arena');
  const bob = player('bob', 'arena');
  await waitFor(() => inRoom(alice, 2) && inRoom(bob, 2), 'alice and bob to see each other');
  check('two players join the same room and both see two players', true, `status ${alice.status()}/${bob.status()}`);
  check('a new player starts with full health, alive, at a spawn index in the list', alice.view().self?.health === 100 && alice.view().self?.alive === true && (alice.view().self?.spawnIndex ?? -1) < 4);

  // 2. Rules mismatch and a full room.
  const odd = player('oddball', 'arena', { bodyDamage: 21 });
  await waitFor(() => odd.status() === 'refused', 'the rules mismatch to be refused');
  check('a client with different rules is refused', odd.refusal()?.includes('rules differ') === true, `"${odd.refusal()}"`);
  const carol = player('carol', 'arena');
  await waitFor(() => inRoom(carol, 3), 'carol to join');
  const dave = player('dave', 'arena');
  await waitFor(() => dave.status() === 'refused', 'the full room to refuse dave');
  check('a fourth player is refused when the room holds 3', dave.refusal()?.includes('full') === true, `"${dave.refusal()}"`);

  // 3. Unlogged traffic: poses, shots, identity.
  const received: Array<{ from: string; x: number }> = [];
  bob.onPose((from, p) => received.push({ from, x: p.position.x }));
  const shots: string[] = [];
  bob.onShot((from) => shots.push(from));
  alice.sendPose(pose(12.5));
  await waitFor(() => received.length === 1, 'bob to receive a pose');
  check('a pose reaches the other player with the sender id and its numbers', received[0]?.from === 'alice' && received[0]?.x === 12.5, JSON.stringify(received[0]));
  received.length = 0;
  const burstStart = performance.now();
  for (let i = 0; i < 60; i += 1) {
    alice.sendPose(pose(i));
    await sleep(16);
  }
  const burstSeconds = (performance.now() - burstStart) / 1000;
  await sleep(150);
  const rate = received.length / burstSeconds;
  check('poses are limited to about 20 per second', rate >= 14 && rate <= 21, `${received.length} of 60 calls in ${burstSeconds.toFixed(2)} s = ${rate.toFixed(1)} per second`);
  alice.sendShot({ origin: { x: 0, y: 1.6, z: 0 }, end: { x: 5, y: 1, z: 5 }, surfaceNormal: null });
  await waitFor(() => shots.length === 1, 'bob to receive a shot');
  check('a shot notice reaches the other player', shots[0] === 'alice');

  // A raw connection pretending to be alice in an ephemeral message.
  const raw = new WebSocket(url);
  await new Promise<void>((resolve) => raw.addEventListener('open', () => resolve(), { once: true }));
  raw.send(JSON.stringify({ type: 'join', roomId: 'arena', lastSeq: 0, credentials: JSON.stringify({ player: 'mallory', session: 'sm1' }) }));
  await sleep(200);
  received.length = 0;
  raw.send(JSON.stringify({ type: 'ephemeral-send', roomId: 'arena', payload: { ...{ k: 'pose', v: 1, n: 1, t: 1, x: 1, y: 1, z: 1, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, g: 1, f: 0, r: 0, c: 0 }, p: 'alice' } }));
  await waitFor(() => received.length === 1, 'the forged pose to arrive');
  check('a forged player id in an ephemeral message is replaced by the real one', received[0]?.from === 'mallory', `from ${received[0]?.from}`);
  raw.close();

  // 4. Combat.
  await sleep(300); // spawn protection (200 ms) is over
  const self = await alice.reportHit({ shooter: 'alice', target: 'alice', part: 'body', damage: 0 });
  check('a player cannot hit itself', !self.ok, self.reason ?? '');
  const first = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0 });
  await waitFor(() => bob.view().self?.health === 80 && alice.view().players.find((p) => p.id === 'bob')?.health === 80, 'bob at 80');
  check('a body hit takes 20 health on both screens', first.ok);
  for (let i = 0; i < 4; i += 1) await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0 });
  await waitFor(() => bob.view().self?.alive === false, 'bob to die');
  const dead = bob.view().self;
  const killer = alice.view().players.find((p) => p.id === 'alice');
  check('five body hits kill: health 0, deaths 1, killer alice, and alice has 1 kill', dead?.health === 0 && dead.deaths === 1 && dead.killer === 'alice' && killer?.kills === 1);
  const again = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0 });
  check('a dead player cannot be hit again', !again.ok, again.reason ?? '');

  // 5. Respawn.
  const early = await bob.requestRespawn();
  check('respawn before the delay is refused', !early.ok, early.reason ?? '');
  const before = bob.view().self?.spawnIndex;
  await sleep(450);
  const late = await bob.requestRespawn();
  await waitFor(() => bob.view().self?.alive === true, 'bob to respawn');
  check('respawn after the delay is accepted: full health, new spawn point, respawn count 1', late.ok && bob.view().self?.health === 100 && bob.view().self?.respawns === 1 && bob.view().self?.spawnIndex !== before, `spawn ${before} -> ${bob.view().self?.spawnIndex}`);
  const protectedHit = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'head', damage: 0 });
  check('a freshly respawned player is protected for a moment', !protectedHit.ok, protectedHit.reason ?? '');
  await sleep(250);
  const head = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'head', damage: 0 });
  await waitFor(() => bob.view().self?.health === 60, 'bob at 60 after a head hit');
  check('a head hit takes 40 health', head.ok);

  // 6. Leaving and refreshing.
  bob.close();
  await waitFor(() => !alice.view().players.some((p) => p.id === 'bob'), 'bob to be removed');
  check('closing a tab removes the player for everyone', true);
  const carolOld = carol;
  const carolNew = player('carol', 'arena', {}, 'carol-second-page');
  await waitFor(() => carolNew.view().self !== undefined, 'the refreshed page to be in the match');
  carolOld.close();
  await sleep(500);
  check('the old page closing after a refresh does not remove the player', alice.view().players.some((p) => p.id === 'carol') && carolNew.view().self !== undefined);

  // 7. Rooms are isolated.
  const loner = player('erin', 'other-room');
  await waitFor(() => inRoom(loner, 1), 'erin to join the other room');
  check('another room does not see the first room', loner.view().players.length === 1 && !alice.view().players.some((p) => p.id === 'erin'));
} catch (error) {
  check('smoke run completed', false, String(error));
} finally {
  for (const s of sessions) s.close();
  await server.stop();
}

console.log(results.join('\n'));
console.log(`\n${logLines.length} server log lines, for example:\n  ${logLines.slice(0, 6).join('\n  ')}`);
process.exit(results.some((line) => line.startsWith('FAIL')) ? 1 : 0);
