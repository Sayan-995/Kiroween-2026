// Starts the match server: pnpm dev:server (or `pnpm dev`, which also starts the client).
// Reads config/match.json and config/spawn-points.json, validates them, and stops cleanly on Ctrl+C.
// The PORT environment variable, when set, replaces `server.port` (hosting services choose the port).
// It listens on `server.host`: 0.0.0.0 (the default) lets friends on the same network join, 127.0.0.1 keeps it local.
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { buildRules, parseMatchConfig, parseSpawnPoints } from '@game2/match-app';
import type { ConfigError } from '@game2/match-app';
import { createSha256 } from '@syncengine/canonical';
import { createMemoryLogStore } from '@syncengine/store';
import { createMatchServer } from './server.js';

const log = (line: string): void => console.log(`[match-server] ${line}`);

function fail(file: string, errors: readonly ConfigError[]): never {
  for (const error of errors) console.error(`[match-server] ${file}: ${error.key}: ${error.message}`);
  process.exit(1);
}

/** The IPv4 addresses of this PC on its networks, without the loopback address. */
function lanAddresses(): readonly string[] {
  return Object.values(networkInterfaces())
    .flatMap((entries) => entries ?? [])
    .filter((entry) => entry.family === 'IPv4' && !entry.internal)
    .map((entry) => entry.address);
}

async function readJson(name: string): Promise<unknown> {
  const url = new URL(`../../../config/${name}`, import.meta.url);
  try {
    return JSON.parse(await readFile(fileURLToPath(url), 'utf8'));
  } catch (cause) {
    console.error(`[match-server] cannot read config/${name}: ${String(cause)}`);
    process.exit(1);
  }
}

const config = parseMatchConfig(await readJson('match.json'));
if (!config.ok) fail('config/match.json', config.error);
const spawns = parseSpawnPoints(await readJson('spawn-points.json'));
if (!spawns.ok) fail('config/spawn-points.json', spawns.error);
const rules = buildRules(config.value, spawns.value);
if (!rules.ok) fail('config', rules.error);

/** The port from the PORT environment variable, or config.server.port when PORT is not set. */
function choosePort(fallback: number): number {
  const raw = process.env['PORT'];
  if (raw === undefined || raw === '') return fallback;
  const port = Number(raw);
  if (!/^\d+$/.test(raw) || port < 1 || port > 65535) {
    console.error('[match-server] PORT must be a whole number from 1 to 65535.');
    process.exit(1);
  }
  return port;
}

const server = createMatchServer({
  rules: rules.value,
  server: { ...config.value.server, port: choosePort(config.value.server.port) },
  clock: { now: () => Date.now() },
  hash: createSha256(),
  store: createMemoryLogStore(),
  host: config.value.server.host,
  log,
});

const port = await server.start();
if (config.value.server.host === '0.0.0.0') {
  // Other PCs on the same network connect to one of these. The client finds it from the address it was opened with.
  for (const address of lanAddresses()) log(`on your network: ws://${address}:${port}`);
}
log(`${rules.value.spawnPoints.length} spawn points, up to ${rules.value.maxPlayers} players per room, ${config.value.server.maxRooms} rooms`);

// Ctrl+C on a PC and the stop signal of a container host end the server the same way.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    log('stopping');
    void server.stop().then(() => process.exit(0));
  });
}
