// Starts the match server on localhost: pnpm dev:server (or `pnpm dev`, which also starts the client).
// Reads config/match.json and config/spawn-points.json, validates them, and stops cleanly on Ctrl+C.
import { readFile } from 'node:fs/promises';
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

const server = createMatchServer({
  rules: rules.value,
  server: config.value.server,
  clock: { now: () => Date.now() },
  hash: createSha256(),
  store: createMemoryLogStore(),
  host: '127.0.0.1',
  log,
});

await server.start();
log(`${rules.value.spawnPoints.length} spawn points, up to ${rules.value.maxPlayers} players per room, ${config.value.server.maxRooms} rooms`);

process.once('SIGINT', () => {
  log('stopping');
  void server.stop().then(() => process.exit(0));
});
