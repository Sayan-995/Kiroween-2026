import type { ByteSource } from '@game2/contracts';
import { buildRules, parseMatchConfig, parseSpawnPoints } from '@game2/match-app';
import type { ConfigError } from '@game2/match-app';
import { createDefaultHash, createNetClient, createTimerScheduler } from '@game2/net-client';
import { createRapierWorldFactory } from '@game2/physics-rapier';
import { resolveMovementConfig } from '@game2/sim';
import matchConfigFile from '../../../config/match.json';
import spawnPointsFile from '../../../config/spawn-points.json';
import qualityFile from '../../../config/quality.json';
import testRouteFile from '../../../config/test-route.json';
import weaponsFile from '../../../config/weapons.json';
import { createWebSoundPlayer } from './audio/web-sound-player.js';
import { DEFAULT_CLIENT_OPTIONS } from './client-options.js';
import { startGame } from './game.js';
import type { GameMode } from './modes/game-mode.js';
import { parseQualityConfig } from './quality/quality-config.js';
import { createQualityController } from './quality/quality-controller.js';
import { createStorageStore, loadQualityPreferences, persistQualityChoice } from './quality/quality-preferences.js';
import { createMatchMode } from './modes/match-mode.js';
import { createOfflineMode } from './modes/offline-mode.js';
import { readUrlParams } from './url-params.js';
import { parseTestRoute } from './view/test-route.js';
import { parseWeaponRegistry } from './weapons/weapon-registry.js';

const QUALITY_STORAGE_KEY = 'game2.quality';
/** Reads files over HTTP from a base URL. */
function createHttpByteSource(baseUrl: string): ByteSource {
  return {
    async read(name: string): Promise<Uint8Array> {
      const response = await fetch(`${baseUrl}/${name}`);
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${baseUrl}/${name}`);
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}

/** Shows a problem on the page and stops. Text only: nothing received from outside is used as HTML. */
function showProblem(title: string, lines: readonly string[]): void {
  const box = document.createElement('pre');
  box.id = 'startup-problem';
  box.textContent = [title, ...lines.map((line) => `  ${line}`)].join('\n');
  box.style.cssText = 'color:#fff;padding:16px;position:fixed;top:0;left:0;font:14px/1.5 monospace;white-space:pre-wrap;max-width:90vw;background:rgba(80,0,0,0.85);';
  document.body.append(box);
}

const describe = (errors: readonly ConfigError[]): readonly string[] => errors.map((e) => `${e.key}: ${e.message}`);

/** Builds the match mode from the URL and the config files, or explains why it cannot. */
function createMatchModeFromUrl(): GameMode | undefined {
  const config = parseMatchConfig(matchConfigFile);
  if (!config.ok) {
    showProblem('config/match.json is not valid:', describe(config.error));
    return undefined;
  }
  const choice = readUrlParams({
    search: location.search,
    storage: sessionStorage,
    newId: () => crypto.randomUUID(),
    defaultServer: `ws://127.0.0.1:${config.value.server.port}`,
  });
  if (choice.kind === 'offline') return createOfflineMode();
  if (choice.kind === 'invalid') {
    showProblem('The page address has a problem:', choice.errors);
    return undefined;
  }
  const points = parseSpawnPoints(spawnPointsFile);
  if (!points.ok) {
    showProblem('config/spawn-points.json is not valid:', describe(points.error));
    return undefined;
  }
  const rules = buildRules(config.value, points.value);
  if (!rules.ok) {
    showProblem('The match rules are not valid:', describe(rules.error));
    return undefined;
  }
  const weapons = parseWeaponRegistry(weaponsFile);
  if (!weapons.ok) {
    showProblem('config/weapons.json is not valid:', weapons.errors);
    return undefined;
  }
  const { params } = choice;
  const session = createNetClient({
    roomId: params.room,
    playerId: params.player,
    sessionId: params.session,
    serverUrl: params.server,
    rules: rules.value,
    net: config.value.net,
    hash: createDefaultHash(),
    scheduler: createTimerScheduler(),
    now: () => performance.now(),
    newActionId: () => crypto.randomUUID(),
  });
  return createMatchMode({ session, net: config.value.net, ui: config.value.ui, weapons: weapons.value });
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const hudRoot = document.querySelector<HTMLElement>('#hud-root');
  if (canvas === null || hudRoot === null) throw new Error('index.html is missing #game or #hud-root');

  const config = resolveMovementConfig(undefined);
  if (!config.ok) throw new Error(`Invalid movement config: ${config.error.map((e) => `${e.key}: ${e.message}`).join('; ')}`);

  const mode = createMatchModeFromUrl();
  if (mode === undefined) return;

  const spawnResponse = await fetch('/assets/spawn.json');
  if (!spawnResponse.ok) throw new Error(`Could not load /assets/spawn.json (HTTP ${spawnResponse.status}). Run "pnpm assets:prepare".`);
  const spawn = (await spawnResponse.json()) as { x: number; z: number };

  // The test route is a debug tool: a bad file shows a problem on the page but does not stop the game.
  const testRoute = parseTestRoute(testRouteFile);
  if (!testRoute.ok) showProblem('config/test-route.json is not valid:', testRoute.error);

  const qualityConfig = parseQualityConfig(qualityFile);
  if (!qualityConfig.ok) {
    showProblem('config/quality.json is not valid:', qualityConfig.error);
    return;
  }
  // The player's saved choice, or the plain first-run rule (Medium). The game never changes it by itself.
  const store = createStorageStore(() => localStorage, QUALITY_STORAGE_KEY);
  const saved = loadQualityPreferences(store);
  const quality = createQualityController(qualityConfig.value, saved.preset, saved.renderScale);
  persistQualityChoice(quality, store);

  await startGame({
    quality,
    // `?ktx2=0` loads the plain pictures instead of the compressed ones, for comparing the two.
    options: { ...DEFAULT_CLIENT_OPTIONS, compressedTextures: new URLSearchParams(location.search).get('ktx2') !== '0' },
    ...(testRoute.ok ? { testRoute: testRoute.value } : {}),
    win: window,
    doc: document,
    canvas,
    hudRoot,
    bytes: createHttpByteSource('/assets/terrain'),
    clock: { nowMs: () => performance.now() },
    worldFactory: createRapierWorldFactory(),
    movementConfig: config.value,
    spawnPoint: spawn,
    mode,
    createSoundPlayer: ({ masterVolume, warn }) =>
      createWebSoundPlayer({
        context: new AudioContext(),
        read: async (file) => {
          const response = await fetch(`/assets/audio/${file}`);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return response.arrayBuffer();
        },
        random: Math.random,
        masterVolume,
        warn,
      }),
  });
}

main().catch((cause: unknown) => {
  const message = `Startup failed: ${String(cause)}`;
  console.error(message);
  showProblem(message, []);
});
