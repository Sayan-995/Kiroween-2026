// Server smoke test: starts the real match server and drives it with real net clients over WebSockets.
// Not a test suite: it prints one PASS or FAIL line per check. Run: pnpm match-smoke
import { randomUUID } from 'node:crypto';
import type { MatchSession, PoseSample } from '@game2/contracts';
import {
  DEFAULT_NET_OPTIONS,
  DEFAULT_RULE_NUMBERS,
  MAX_PICKUPS_PER_PLAYER,
  REFUSALS,
  START_DELAY_MS,
  formNotReady,
  hitDamage,
  pickupDistance,
  validateMatchRules,
  wantedKits,
  wantedPickups,
} from '@game2/match-app';
import type { JoinMode, MatchRules } from '@game2/match-app';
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

// Short delays so the run is quick. The room holds 3 players so "room full" can be checked. The points are 25 m apart.
const rules: MatchRules = {
  ...DEFAULT_RULE_NUMBERS,
  maxPlayers: 3,
  respawnDelayMs: 400,
  spawnProtectionMs: 200,
  lobbyDurationMs: 60_000,
  minSpawnDistanceCm: 2000,
  healthKitCount: 2,
  ammoPackCount: 1,
  animalForms: ['eagle', 'snake'],
  spawnPoints: [
    { x: 0, z: 0 },
    { x: 2500, z: 0 },
    { x: 5000, z: 0 },
    { x: 7500, z: 0 },
  ],
};

// The server clock is the wall clock plus a skew the script moves forward to end the lobby without waiting a minute.
const skew = { ms: 0 };
const serverClock = (): number => Date.now() + skew.ms;

const logLines: string[] = [];
const hash = createDefaultHash();
const server = createMatchServer({
  rules,
  server: { host: '127.0.0.1', port: 0, maxRooms: 16 },
  clock: { now: serverClock },
  hash,
  store: createMemoryLogStore(),
  host: '127.0.0.1',
  log: (line) => logLines.push(line),
});
const port = await server.start();
const url = `ws://127.0.0.1:${port}`;

interface PlayerOptions {
  readonly intent?: JoinMode;
  readonly overrides?: Partial<MatchRules>;
  readonly session?: string;
  readonly name?: string;
}

const sessions: MatchSession[] = [];
function player(id: string, room: string, options: PlayerOptions = {}): MatchSession {
  const session$ = createNetClient({
    roomId: room,
    playerId: id,
    sessionId: options.session ?? `s-${randomUUID().slice(0, 8)}`,
    serverUrl: url,
    intent: options.intent ?? 'join',
    name: options.name ?? id,
    rules: { ...rules, ...options.overrides },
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
const refusedWith = async (s: MatchSession, what: string): Promise<string> => {
  await waitFor(() => s.status() === 'refused', what);
  return s.refusal() ?? '';
};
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
  form: 'soldier',
  motion: '',
});

const CODE = 'K7QM4P';

try {
  // 1. Creating and joining a room.
  // Replaced by a new page when the host's page drops during the match (7d).
  let alice = player('alice', CODE, { intent: 'create', name: 'Alice' });
  await waitFor(() => inRoom(alice, 1), 'alice to create the room');
  const room = alice.view().room;
  check(
    'creating a room records the host and a start time one lobby after the creation',
    room?.host === 'alice' && room.code === CODE && room.startsAt - room.createdAt === rules.lobbyDurationMs,
    JSON.stringify(room),
  );
  const estimate = alice.serverNow();
  check('the client estimates the server clock from its own join', estimate !== undefined && Math.abs(estimate - serverClock()) < 200, `off by ${estimate === undefined ? '?' : Math.round(estimate - serverClock())} ms`);

  const bob = player('bob', CODE, { name: 'Bob' });
  await waitFor(() => inRoom(alice, 2) && inRoom(bob, 2), 'alice and bob to see each other');
  const names = [...bob.view().players].sort((a, b) => a.order - b.order).map((p) => `${p.order}:${p.name}`);
  check('a second player joins with the code; both see two players in join order with names', names.join(',') === '0:Alice,1:Bob', names.join(','));
  check('a new player starts with full health and alive', bob.view().self?.health === 100 && bob.view().self?.alive === true);

  // 2. Refusals in the lobby.
  const zed = player('zed', CODE, { intent: 'create' });
  check('creating a room with a code in use is refused', (await refusedWith(zed, 'the second create to be refused')) === REFUSALS.codeInUse, `"${zed.refusal()}"`);
  const lost = player('lost', 'NOPE22');
  check('joining a code nobody created is refused', (await refusedWith(lost, 'the unknown code to be refused')) === REFUSALS.noRoom, `"${lost.refusal()}"`);
  const odd = player('oddball', CODE, { overrides: { bodyDamage: 21 } });
  check('a client with different rules is refused', (await refusedWith(odd, 'the rules mismatch to be refused')) === REFUSALS.rules, `"${odd.refusal()}"`);
  const carol = player('carol', CODE);
  await waitFor(() => inRoom(carol, 3), 'carol to join');
  const dave = player('dave', CODE);
  check('a fourth player is refused when the room holds 3', (await refusedWith(dave, 'the full room to refuse dave')) === REFUSALS.full, `"${dave.refusal()}"`);
  const distinct = (s: MatchSession): boolean => new Set(s.view().players.map((p) => p.spawnIndex)).size === s.view().players.length;
  check('every player holds a different spawn point', distinct(alice), alice.view().players.map((p) => p.spawnIndex).join(','));

  const earlyHit = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 0 });
  check('a hit in the lobby is refused', !earlyHit.ok && earlyHit.reason === REFUSALS.notStarted, earlyHit.reason ?? '');
  const earlyRespawn = await bob.requestRespawn();
  check('a respawn in the lobby is refused', !earlyRespawn.ok && earlyRespawn.reason === REFUSALS.notStarted, earlyRespawn.reason ?? '');
  const earlyTransform = await alice.requestTransform('eagle');
  check('a transformation in the lobby is refused', !earlyTransform.ok && earlyTransform.reason === REFUSALS.notStarted, earlyTransform.reason ?? '');
  const own = (s: MatchSession): string => JSON.stringify(s.view().pickups);
  check(
    "every player has its own healthKitCount kits and ammoPackCount packs, all there, and its view holds no one else's",
    [alice, bob, carol].every((s) => s.view().pickups?.kitsReadyAt.length === rules.healthKitCount && s.view().pickups?.ammoReadyAt.length === rules.ammoPackCount && s.view().pickups?.kitsReadyAt.every((at) => at === 0)) &&
      !('kits' in alice.view()) &&
      !('ammoPacks' in alice.view()),
    own(alice),
  );
  // What decides how many own pickups are out and how far away: the same functions as on the player's page.
  const counts = [100, 99, 67, 66, 34, 33, 1].map((h) => wantedPickups(h, 100, 3));
  check('no kit at full health; then 1, 2 or 3 kits as more health is missing', counts.join(',') === '0,1,1,2,2,3,3', counts.join(','));
  check('a venom bite at full health still puts out one kit (a kit cures it)', wantedKits(100, 100, true, 3) === 1 && wantedKits(100, 100, false, 3) === 0);
  const closeBy = pickupDistance(10, 100, 6, 50);
  const halfway = pickupDistance(50, 100, 6, 50);
  const farAway = pickupDistance(95, 100, 6, 50);
  check(
    'the more health (or rounds) is left, the farther the next pickup is put',
    closeBy < halfway && halfway < farAway && pickupDistance(0, 100, 6, 50) === 6,
    `${closeBy.toFixed(1)} < ${halfway.toFixed(1)} < ${farAway.toFixed(1)} m`,
  );
  const tooMany = validateMatchRules({ ...rules, healthKitCount: 4, ammoPackCount: 3 });
  check(`kits and packs of one player together are at most ${MAX_PICKUPS_PER_PLAYER}`, MAX_PICKUPS_PER_PLAYER === 6 && !tooMany.ok && validateMatchRules({ ...rules, healthKitCount: 3, ammoPackCount: 3 }).ok);
  const earlyPickup = await alice.requestPickup(0);
  check('a pickup in the lobby is refused', !earlyPickup.ok && earlyPickup.reason === REFUSALS.notStarted, earlyPickup.reason ?? '');

  const guestStart = await bob.requestStart();
  check('a player who is not the host cannot start the match', !guestStart.ok && guestStart.reason === REFUSALS.hostOnly && alice.view().room?.startsAt === room?.startsAt, guestStart.reason ?? '');

  carol.close();
  await waitFor(() => inRoom(alice, 2), 'carol to leave the lobby');
  const frank = player('frank', CODE, { session: 'frank-first-page' });
  await waitFor(() => inRoom(frank, 3), 'frank to take the free place');
  check('leaving the lobby frees a place and its spawn point for a later joiner', distinct(frank), frank.view().players.map((p) => p.spawnIndex).join(','));

  // 3. Unlogged traffic: poses, shots, identity. Not gated by the lobby.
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
  check('poses are limited to about 30 per second', rate >= 20 && rate <= 32, `${received.length} of 60 calls in ${burstSeconds.toFixed(2)} s = ${rate.toFixed(1)} per second`);
  // Delay of a pose through the real server (both clients run in this process, so their clocks are the same clock).
  const delays: number[] = [];
  const offDelay = bob.onPose((from, p) => {
    if (from === 'alice') delays.push(performance.now() - p.sentAtMs);
  });
  for (let i = 0; i < 40; i += 1) {
    alice.sendPose(pose(i));
    await sleep(55);
  }
  await sleep(100);
  offDelay();
  const sorted = [...delays].sort((x, y) => x - y);
  const median = sorted[Math.floor(sorted.length / 2)] ?? NaN;
  const worst = sorted[sorted.length - 1] ?? NaN;
  check('a pose crosses the server in under 20 ms (median, localhost)', median < 20, `${delays.length} poses, median ${median.toFixed(1)} ms, worst ${worst.toFixed(1)} ms`);

  alice.sendShot({ origin: { x: 0, y: 1.6, z: 0 }, end: { x: 5, y: 1, z: 5 }, surfaceNormal: null });
  await waitFor(() => shots.length === 1, 'bob to receive a shot');
  check('a shot notice reaches the other player', shots[0] === 'alice');

  // A raw connection pretending to be alice in an ephemeral message.
  const raw = new WebSocket(url);
  await new Promise<void>((resolve) => raw.addEventListener('open', () => resolve(), { once: true }));
  raw.send(JSON.stringify({ type: 'join', roomId: CODE, lastSeq: 0, credentials: JSON.stringify({ player: 'mallory', session: 'sm1' }) }));
  await sleep(200);
  received.length = 0;
  raw.send(JSON.stringify({ type: 'ephemeral-send', roomId: CODE, payload: { ...{ k: 'pose', v: 2, n: 1, t: 1, x: 1, y: 1, z: 1, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, g: 1, f: 0, r: 0, c: 0, fm: 'eagle', mo: 'glide' }, p: 'alice' } }));
  await waitFor(() => received.length === 1, 'the forged pose to arrive');
  check('a forged player id in an ephemeral message is replaced by the real one', received[0]?.from === 'mallory', `from ${received[0]?.from}`);
  raw.close();

  // 4. The host starts the match: it begins START_DELAY_MS later on every screen. Then move the server clock past that
  // and past the spawn protection (200 ms).
  const hostStart = await alice.requestStart();
  await waitFor(() => bob.view().room?.startsAt !== room?.startsAt, 'bob to see the new start time');
  const planned = bob.view().room;
  const remaining = planned === undefined ? NaN : planned.startsAt - serverClock();
  check(
    'the host starts the match: it begins 3 seconds later on every screen',
    hostStart.ok && START_DELAY_MS === 3000 && planned?.startsAt === alice.view().room?.startsAt && remaining > START_DELAY_MS - 500 && remaining <= START_DELAY_MS,
    `${hostStart.reason ?? 'accepted'}, ${Math.round(remaining)} ms left`,
  );
  const stillEarly = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 0 });
  check('before the 3 seconds have passed a hit is still refused', !stillEarly.ok && stillEarly.reason === REFUSALS.notStarted, stillEarly.reason ?? '');
  const countdownJoiner = player('hank', CODE);
  check(
    'once the host pressed start, a new player is refused during the countdown with "Game has started already."',
    (await refusedWith(countdownJoiner, 'the joiner during the countdown to be refused')) === REFUSALS.started && REFUSALS.started === 'Game has started already.',
    `"${countdownJoiner.refusal()}"`,
  );
  skew.ms += START_DELAY_MS + 300;
  const lateStart = await alice.requestStart();
  check('starting a match that has started is refused', !lateStart.ok && lateStart.reason === REFUSALS.started, lateStart.reason ?? '');
  // The room is full (3), so make room first to see the "started" refusal rather than "full".
  frank.close();
  await waitFor(() => inRoom(alice, 2), 'frank to leave');
  const gina = player('gina', CODE);
  check('a new player is refused once the match has started', (await refusedWith(gina, 'the late joiner to be refused')) === REFUSALS.started, `"${gina.refusal()}"`);

  // 5. Combat.
  const self = await alice.reportHit({ shooter: 'alice', target: 'alice', part: 'body', damage: 0, distanceMeters: 0 });
  check('a player cannot hit itself', !self.ok, self.reason ?? '');
  const first = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 0 });
  await waitFor(() => bob.view().self?.health === 80 && alice.view().players.find((p) => p.id === 'bob')?.health === 80, 'bob at 80');
  check('after the start a body hit takes 20 health on both screens', first.ok, first.reason ?? '');
  for (let i = 0; i < 4; i += 1) await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 0 });
  await waitFor(() => bob.view().self?.alive === false, 'bob to die');
  const dead = bob.view().self;
  const killer = alice.view().players.find((p) => p.id === 'alice');
  check('five body hits kill: health 0, deaths 1, killer alice, and alice has 1 kill', dead?.health === 0 && dead.deaths === 1 && dead.killer === 'alice' && killer?.kills === 1);
  const again = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 0 });
  check('a dead player cannot be hit again', !again.ok, again.reason ?? '');

  // 6. Respawn.
  const early = await bob.requestRespawn();
  check('respawn before the delay is refused', !early.ok, early.reason ?? '');
  const before = bob.view().self?.spawnIndex;
  await sleep(450);
  const late = await bob.requestRespawn();
  await waitFor(() => bob.view().self?.alive === true, 'bob to respawn');
  check('respawn after the delay is accepted: full health, new spawn point, respawn count 1', late.ok && bob.view().self?.health === 100 && bob.view().self?.respawns === 1 && bob.view().self?.spawnIndex !== before, `spawn ${before} -> ${bob.view().self?.spawnIndex}`);
  const protectedHit = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'head', damage: 0, distanceMeters: 0 });
  check('a freshly respawned player is protected for a moment', !protectedHit.ok, protectedHit.reason ?? '');
  await sleep(250);
  const head = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'head', damage: 0, distanceMeters: 0 });
  await waitFor(() => bob.view().self?.health === 70, 'bob at 70 after a head hit');
  check('a head hit takes 30 health', head.ok);

  // 6b. Transformation.
  const formOf = (s: MatchSession, id: string) => s.view().players.find((p) => p.id === id);
  const unknown = await alice.requestTransform('dragon');
  check('a transformation into an unknown form is refused', !unknown.ok && unknown.reason === REFUSALS.unknownForm, unknown.reason ?? '');
  const toEagle = await alice.requestTransform('eagle');
  await waitFor(() => formOf(bob, 'alice')?.form === 'eagle', 'bob to see alice as the eagle');
  const eagleView = formOf(bob, 'alice');
  check(
    'after the start a player can turn into the eagle; others see the form and when it ends',
    toEagle.ok && eagleView?.formEndsAt !== null && eagleView !== undefined && eagleView.formEndsAt - serverClock() > rules.maxFormMs - 1000,
    `ends in ${eagleView?.formEndsAt === null || eagleView === undefined ? '?' : eagleView.formEndsAt - serverClock()} ms`,
  );
  const eagleShot = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 0 });
  await waitFor(() => bob.view().self?.health === 50, 'bob at 50 after the dive of the eagle');
  check('the attack of a transformed player (the dive of the eagle) counts like a shot', eagleShot.ok, eagleShot.reason ?? '');
  const shotAtEagle = await bob.reportHit({ shooter: 'bob', target: 'alice', part: 'body', damage: 0, distanceMeters: 0 });
  await waitFor(() => alice.view().self?.health === 80, 'alice at 80');
  check('the eagle can be hit and loses the same health', shotAtEagle.ok, shotAtEagle.reason ?? '');
  const twice = await alice.requestTransform('eagle');
  check('turning into the form one already has is refused', !twice.ok && twice.reason === REFUSALS.sameForm, twice.reason ?? '');
  // Half of the form is used when she changes back, so only half of the cooldown is left.
  skew.ms += rules.maxFormMs / 2;
  const back = await alice.requestTransform('soldier');
  await waitFor(() => formOf(alice, 'alice')?.form === 'soldier', 'alice to be the soldier');
  const cooling = await alice.requestTransform('eagle');
  check('changing back early is allowed, then half the cooldown (half the form used) refuses the next transformation', back.ok && !cooling.ok && /^Transform ready in [89] s\.$/.test(cooling.reason ?? ''), cooling.reason ?? '');
  skew.ms += rules.formCooldownMs + 100;
  const again2 = await alice.requestTransform('eagle');
  skew.ms += rules.maxFormMs + 100;
  const afterLimit = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 0 });
  await waitFor(() => bob.view().self?.health === 30, 'bob at 30');
  const stillSoldier = await alice.requestTransform('soldier');
  check(
    'after the cooldown a player can transform again, and after the limit counts as the soldier with no action',
    again2.ok && afterLimit.ok && !stillSoldier.ok && stillSoldier.reason === REFUSALS.sameForm,
    `transform ${again2.ok}, hit after limit ${afterLimit.ok}, soldier ${stillSoldier.reason ?? 'accepted'}`,
  );
  const bobEagle = await bob.requestTransform('eagle');
  await waitFor(() => formOf(alice, 'bob')?.form === 'eagle', 'alice to see bob as the eagle');
  for (let i = 0; i < 2; i += 1) await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 0 });
  await waitFor(() => bob.view().self?.alive === false, 'the eagle bob to die');
  check('a dead eagle is the soldier again', bobEagle.ok && bob.view().self?.form === 'soldier' && bob.view().self?.formEndsAt === null, `form ${bob.view().self?.form}`);
  skew.ms += rules.respawnDelayMs + 100;
  const revived = await bob.requestRespawn();
  await waitFor(() => bob.view().self?.alive === true, 'bob to respawn');
  check('the respawned player is the soldier with full health', revived.ok && bob.view().self?.form === 'soldier' && bob.view().self?.health === 100);
  skew.ms += rules.spawnProtectionMs + 100;
  await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'head', damage: 0, distanceMeters: 0 });
  await waitFor(() => bob.view().self?.health === 70, 'bob at 70 again');

  // 6c. Damage falls off with distance and is capped.
  const far = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 100 });
  await waitFor(() => bob.view().self?.health === 60, 'bob at 60 after a far hit');
  check('a body hit from 100 m takes half damage (10)', far.ok, far.reason ?? '');
  const middle = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 37.5 });
  await waitFor(() => bob.view().self?.health === 45, 'bob at 45 after a hit from 37.5 m');
  check('a body hit from 37.5 m takes 75 percent (15)', middle.ok, middle.reason ?? '');
  const arm = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'arm', damage: 0, distanceMeters: 0 });
  await waitFor(() => bob.view().self?.health === 33, 'bob at 33 after an arm hit');
  check('an arm hit takes 12 health', arm.ok, arm.reason ?? '');
  const leg = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'leg', damage: 0, distanceMeters: 0 });
  await waitFor(() => bob.view().self?.health === 23, 'bob at 23 after a leg hit');
  check('a leg hit takes 10 health', leg.ok, leg.reason ?? '');
  check(
    'every zone loses the same share with distance',
    hitDamage(rules, 'head', 6000) === 15 && hitDamage(rules, 'body', 6000) === 10 && hitDamage(rules, 'arm', 6000) === 6 && hitDamage(rules, 'leg', 6000) === 5,
    `head ${hitDamage(rules, 'head', 6000)}, body ${hitDamage(rules, 'body', 6000)}, arm ${hitDamage(rules, 'arm', 6000)}, leg ${hitDamage(rules, 'leg', 6000)}`,
  );
  const strong = { ...rules, headDamage: 90, bodyDamage: 40 };
  check(
    'no hit takes more than maxHitDamage (50), and a far hit never drops below 1',
    hitDamage(strong, 'head', 0) === 50 && hitDamage(strong, 'body', 0) === 40 && hitDamage({ ...rules, bodyDamage: 1 }, 'body', 1_000_000) === 1,
    `head ${hitDamage(strong, 'head', 0)}, body ${hitDamage(strong, 'body', 0)}`,
  );

  // 7. Refreshing and leaving during the match.
  const bobNew = player('bob', CODE, { session: 'bob-second-page' });
  await waitFor(() => bobNew.view().self !== undefined && bobNew.serverNow() !== undefined, 'the refreshed page to be in the match');
  bob.close();
  await sleep(500);
  check(
    'a refresh during the match is accepted, keeps the health, and the old page closing does not remove the player',
    alice.view().players.some((p) => p.id === 'bob') && bobNew.view().self?.health === 23,
    `health ${bobNew.view().self?.health}`,
  );
  bobNew.close();
  await waitFor(() => !alice.view().players.some((p) => p.id === 'bob'), 'bob to be hidden');
  check('closing a tab during the match hides the player for everyone', true);
  const bobBack = player('bob', CODE, { session: 'bob-third-page' });
  await waitFor(() => bobBack.view().self !== undefined || bobBack.status() === 'refused', 'bob to come back');
  await waitFor(() => alice.view().players.some((p) => p.id === 'bob'), 'alice to see bob again');
  check(
    'a player whose page closed during the match can come back with its health, while new players stay refused',
    bobBack.status() === 'connected' && bobBack.view().self?.health === 23,
    `status ${bobBack.status()}, health ${bobBack.view().self?.health}, refusal ${bobBack.refusal() ?? 'none'}`,
  );
  bobBack.close();

  // 7a. Health kits.
  const aliceHealth = alice.view().self?.health ?? 0;
  const heal = await alice.requestPickup(0);
  await waitFor(() => alice.view().self?.health === aliceHealth + 1, `alice at ${aliceHealth + 1} after a kit`);
  const kitAfter = alice.view().pickups?.kitsReadyAt;
  check(
    'an own kit gives healthKitPercent of the maximum (1 health) and is back after healthKitRespawnMs; the other kit is still there',
    heal.ok && kitAfter !== undefined && (kitAfter[0] ?? 0) - serverClock() > rules.healthKitRespawnMs - 1000 && (kitAfter[1] ?? Infinity) <= serverClock(),
    `health ${aliceHealth} -> ${alice.view().self?.health}, kits back at ${kitAfter?.map((at) => at - serverClock()).join(', ')} ms`,
  );
  const tooSoon = await alice.requestPickup(0);
  check('a kit cannot be picked up again before it is back', !tooSoon.ok && tooSoon.reason === REFUSALS.kitNotReady, tooSoon.reason ?? '');
  const missing = await alice.requestPickup(9);
  check('a kit that does not exist is refused', !missing.ok && missing.reason === REFUSALS.noKit, missing.reason ?? '');
  for (let i = 0; i < 25 && (alice.view().self?.health ?? 100) < 100; i += 1) {
    skew.ms += rules.healthKitRespawnMs + 10;
    await alice.requestPickup(1);
  }
  await waitFor(() => alice.view().self?.health === 100, 'alice back at full health');
  skew.ms += rules.healthKitRespawnMs + 10;
  const full = await alice.requestPickup(1);
  check('a kit is refused at full health, and kits never heal past the maximum', !full.ok && full.reason === REFUSALS.healthFull && alice.view().self?.health === 100, full.reason ?? '');

  // 7a'. Ammo packs, also the player's own.
  const packBefore = alice.view().pickups?.ammoReadyAt[0];
  const ammo = await alice.requestAmmoPickup(0);
  await waitFor(() => alice.view().pickups?.ammoReadyAt[0] !== packBefore, 'the pack to be taken');
  const packAfter = alice.view().pickups?.ammoReadyAt[0];
  check(
    "an own ammo pack is handed over and is back after ammoPackRespawnMs; the client adds ammoPackRounds (20)",
    ammo.ok && alice.rules.ammoPackRounds === 20 && packAfter !== undefined && packAfter - serverClock() > rules.ammoPackRespawnMs - 1000,
    `${ammo.reason ?? 'accepted'}, back in ${packAfter === undefined ? '?' : packAfter - serverClock()} ms`,
  );
  const packTwice = await alice.requestAmmoPickup(0);
  check('the same pack cannot be taken again before it is back', !packTwice.ok && packTwice.reason === REFUSALS.ammoPackNotReady, packTwice.reason ?? '');
  const noPack = await alice.requestAmmoPickup(9);
  check('a pack that does not exist is refused', !noPack.ok && noPack.reason === REFUSALS.noAmmoPack, noPack.reason ?? '');

  // 7c. The snake's venomous bite. A page estimates the server clock when it joins, and the script has moved the
  // server clock on since then, so the bitten player's page joins again first: its view counts the venom in real time.
  const freshPage = async (id: string, session: string): Promise<MatchSession> => {
    const page = player(id, CODE, { session });
    await waitFor(() => page.view().self !== undefined && page.serverNow() !== undefined, `${id}'s new page to be in the match`);
    return page;
  };
  const bobPage = await freshPage('bob', 'bob-venom-page');
  await waitFor(() => alice.view().players.some((p) => p.id === 'bob'), 'alice to see bob for the bite');
  const soldierBite = await alice.reportBite('bob');
  check('only the snake can bite', !soldierBite.ok && soldierBite.reason === REFUSALS.notVenomous, soldierBite.reason ?? '');
  const toSnake = await alice.requestTransform('snake');
  await waitFor(() => formOf(alice, 'alice')?.form === 'snake', 'alice to be the snake');
  const bobBefore = bobPage.view().self?.health ?? 0;
  const bite = await alice.reportBite('bob');
  await waitFor(() => bobPage.view().self?.poisoned === true, 'bob to be poisoned');
  check(
    'a bite takes biteDamage (10) at once and poisons the target',
    toSnake.ok && bite.ok && bobPage.view().self?.health === bobBefore - rules.biteDamage,
    `${bite.reason ?? 'accepted'}, health ${bobBefore} -> ${bobPage.view().self?.health}`,
  );
  const tooFast = await alice.reportBite('bob');
  check('a second bite within biteCooldownMs is refused', !tooFast.ok && tooFast.reason === REFUSALS.biteNotReady, tooFast.reason ?? '');
  await waitFor(() => bobPage.view().self?.health === bobBefore - rules.biteDamage - 2 * rules.venomDamagePerSecond, 'two seconds of venom', 3500);
  check('the venom takes venomDamagePerSecond (5) every second', true, `health ${bobPage.view().self?.health}`);
  // Alice used her own kits above; bob's are untouched, and taking one of his leaves hers as they were.
  const aliceKitsBefore = own(alice);
  const cureKit = bobPage.view().pickups?.kitsReadyAt.findIndex((at) => at <= serverClock()) ?? -1;
  const cure = cureKit < 0 ? { ok: false, reason: 'no kit available' } : await bobPage.requestPickup(cureKit);
  await waitFor(() => bobPage.view().self?.poisoned === false, 'bob to be cured');
  const cured = bobPage.view().self?.health ?? 0;
  await sleep(1300);
  check('a health kit ends the venom: the health stops dropping', cure.ok && bobPage.view().self?.health === cured, `${cure.reason ?? 'accepted'}, health ${cured} -> ${bobPage.view().self?.health}`);
  check("one player's kits are its own: bob taking his left alice's as they were", cureKit === 0 && own(alice) === aliceKitsBefore, `bob took kit ${cureKit}; alice ${aliceKitsBefore} -> ${own(alice)}`);

  // A lethal dose: bob has 16 health; the bite leaves 6 and the venom takes the rest in 2 seconds. The bite cooldown
  // is passed on the server clock, so bob's page joins again to follow it.
  skew.ms += rules.biteCooldownMs + 100;
  bobPage.close();
  const bobLast = await freshPage('bob', 'bob-lethal-page');
  const killsBefore = formOf(bobLast, 'alice')?.kills ?? 0;
  const deathsBefore = bobLast.view().self?.deaths ?? 0;
  const lethal = await alice.reportBite('bob');
  await waitFor(() => (bobLast.view().self?.deaths ?? 0) > deathsBefore, 'the venom to kill bob', 8000);
  const victim = bobLast.view().self;
  check(
    'venom that takes the last health kills: the death is recorded with the biter as the killer, who gets the kill',
    lethal.ok && victim?.alive === false && victim.health === 0 && victim.killer === 'alice' && formOf(bobLast, 'alice')?.kills === killsBefore + 1,
    `${lethal.reason ?? 'accepted'}, health before ${cured}, alive ${victim?.alive}, killer ${victim?.killer}, kills ${killsBefore} -> ${formOf(bobLast, 'alice')?.kills}`,
  );

  // 7d. The host's page drops during the match: the game goes on for the others, and the host can come back.
  const endsBefore = bobLast.view().room;
  alice.close();
  await waitFor(() => !bobLast.view().players.some((p) => p.id === 'alice'), 'bob to see the host leave');
  skew.ms += rules.respawnDelayMs + 100;
  const withoutHost = await bobLast.requestRespawn();
  await waitFor(() => bobLast.view().self?.alive === true, 'bob to respawn while the host is away');
  const roomWithoutHost = bobLast.view().room;
  check(
    "when the host's page drops during the match the game goes on: the others still respawn, and the clock is unchanged",
    withoutHost.ok && roomWithoutHost?.host === 'alice' && roomWithoutHost.endsAt === endsBefore?.endsAt && roomWithoutHost.endsAt > serverClock(),
    `respawn ${withoutHost.reason ?? 'accepted'}, ends in ${roomWithoutHost === undefined ? '?' : roomWithoutHost.endsAt - serverClock()} ms`,
  );
  alice = await freshPage('alice', 'alice-back-page');
  await waitFor(() => bobLast.view().players.some((p) => p.id === 'alice'), 'bob to see the host back');
  check('the host can come back to the running match', alice.status() === 'connected' && alice.view().room?.host === 'alice');

  // 7b. The match ends matchDurationMs after the start.
  const endsIn = alice.view().room;
  check('the room view says when the match ends', endsIn !== undefined && endsIn.endsAt - endsIn.startsAt === rules.matchDurationMs, `${endsIn === undefined ? '?' : endsIn.endsAt - endsIn.startsAt} ms`);
  skew.ms += rules.matchDurationMs;
  const lateHit = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 0 });
  const lateRespawn = await alice.requestRespawn();
  const lateTransform = await alice.requestTransform('eagle');
  check(
    'after the end hits, respawns and transformations are refused',
    [lateHit, lateRespawn, lateTransform].every((o) => !o.ok && o.reason === REFUSALS.ended),
    [lateHit, lateRespawn, lateTransform].map((o) => o.reason ?? 'accepted').join(' / '),
  );

  // 7e. After the end the room stays closed until the host opens it for a new game.
  const afterEnd = player('jack', CODE);
  check('after the end a new player is refused until the host opens the room again', (await refusedWith(afterEnd, 'the joiner after the end to be refused')) === REFUSALS.inactive, `"${afterEnd.refusal()}"`);
  const guestReopen = await bobLast.requestReopen();
  check('a player who is not the host cannot open the room again', !guestReopen.ok && guestReopen.reason === REFUSALS.hostOnlyReopen, guestReopen.reason ?? 'accepted');
  const firstRound = alice.view().room;
  const reopened = await alice.requestReopen();
  await waitFor(() => bobLast.view().room?.round === 2, 'bob to see the new game');
  const nextRoom = bobLast.view().room;
  const fresh = bobLast.view().players;
  check(
    'the host opens the room again: a new lobby of lobbyDurationMs, round 2, same code, scores and health reset',
    reopened.ok &&
      firstRound?.round === 1 &&
      nextRoom !== undefined &&
      nextRoom.code === CODE &&
      nextRoom.host === 'alice' &&
      nextRoom.startsAt - nextRoom.createdAt === rules.lobbyDurationMs &&
      nextRoom.startsAt > serverClock() &&
      fresh.length === 2 &&
      fresh.every((p) => p.kills === 0 && p.deaths === 0 && p.health === rules.maxHealth && p.alive && p.form === 'soldier' && !p.poisoned) &&
      distinct(bobLast),
    `${reopened.reason ?? 'accepted'}, ${JSON.stringify(nextRoom)}, ${fresh.map((p) => `${p.id}:${p.kills}/${p.deaths}/${p.health}`).join(' ')}`,
  );
  check(
    'in the new game every own kit and pack is there again',
    [alice, bobLast].every((s) => s.view().pickups?.kitsReadyAt.every((at) => at === 0) === true && s.view().pickups?.ammoReadyAt.every((at) => at === 0) === true),
    `${own(alice)} ${own(bobLast)}`,
  );
  const reopenInLobby = await alice.requestReopen();
  check('opening the room again before the game is over is refused', !reopenInLobby.ok && reopenInLobby.reason === REFUSALS.notOver, reopenInLobby.reason ?? 'accepted');
  // Frank left during the first game and kept his seat until now; the new game frees it, so a third player fits again.
  const ivy = player('ivy', CODE, { name: 'Ivy' });
  await waitFor(() => inRoom(ivy, 3) || ivy.status() === 'refused', 'ivy to join the new lobby');
  check('in the new lobby new players can join again, into the seats freed by players who left', inRoom(ivy, 3), `status ${ivy.status()}, refusal ${ivy.refusal() ?? 'none'}`);
  const earlyInNewGame = await alice.reportHit({ shooter: 'alice', target: 'bob', part: 'body', damage: 0, distanceMeters: 0 });
  check('the new lobby refuses hits until its start', !earlyInNewGame.ok && earlyInNewGame.reason === REFUSALS.notStarted, earlyInNewGame.reason ?? 'accepted');

  // 7f. The second game ends while the host's page is gone: the first player still in the room may open it again.
  const secondStart = await alice.requestStart();
  skew.ms += START_DELAY_MS + rules.matchDurationMs + 100;
  alice.close();
  await waitFor(() => !bobLast.view().players.some((p) => p.id === 'alice'), 'bob to see the host leave after the second game');
  check('without the host, the first player still in the room may open it again', secondStart.ok && bobLast.view().room?.reopener === 'bob', `reopener ${bobLast.view().room?.reopener}`);
  const standIn = await bobLast.requestReopen();
  await waitFor(() => bobLast.view().room?.round === 3, 'the third game to open');
  check('the stand-in opens the room again and becomes its host', standIn.ok && bobLast.view().room?.host === 'bob', `${standIn.reason ?? 'accepted'}, host ${bobLast.view().room?.host}`);

  // 8. Rooms are isolated.
  const loner = player('erin', 'W2X9RT', { intent: 'create' });
  await waitFor(() => inRoom(loner, 1), 'erin to create another room');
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
