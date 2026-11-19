import type { ByteSource, MatchSession } from '@game2/contracts';
import { buildRules, parseMatchConfig, parseSpawnPoints } from '@game2/match-app';
import type { ConfigError, JoinMode, MatchConfig, MatchRules } from '@game2/match-app';
import { createDefaultHash, createNetClient, createTimerScheduler } from '@game2/net-client';
import { createRapierWorldFactory } from '@game2/physics-rapier';
import { resolveMovementConfig } from '@game2/sim';
// Ids come from nanoid, not crypto.randomUUID: a page opened from another PC over plain http (http://192.168.x.x)
// is not a secure context, and browsers leave randomUUID out there. nanoid uses crypto.getRandomValues, which works.
import { nanoid } from 'nanoid';
import matchConfigFile from '../../../config/match.json';
import spawnPointsFile from '../../../config/spawn-points.json';
import qualityFile from '../../../config/quality.json';
import testRouteFile from '../../../config/test-route.json';
import weaponsFile from '../../../config/weapons.json';
import { createWebSoundPlayer } from './audio/web-sound-player.js';
import { DEFAULT_CLIENT_OPTIONS } from './client-options.js';
import { chooseDefaultServer } from './default-server.js';
import { startGame } from './game.js';
import { createLobbyScreen } from './hud/lobby-screen.js';
import type { LobbyScreen } from './hud/lobby-screen.js';
import type { GameMode } from './modes/game-mode.js';
import { parseQualityConfig } from './quality/quality-config.js';
import { createQualityController } from './quality/quality-controller.js';
import { createStorageStore, loadQualityPreferences, persistQualityChoice } from './quality/quality-preferences.js';
import { createMatchMode } from './modes/match-mode.js';
import { phaseOf } from './modes/match-phase.js';
import { createOfflineMode } from './modes/offline-mode.js';
import { joinRoom } from './start/join-room.js';
import type { JoinRequest } from './start/join-room.js';
import { newRoomCode } from './start/room-code.js';
import { createStartScreen, displayNameProblem } from './start/start-screen.js';
import { readUrlParams } from './url-params.js';
import type { PageParams } from './url-params.js';
import { parseTestRoute } from './view/test-route.js';
import { cueFiles } from './audio/sound-cues.js';
import { startEarly } from './start-early.js';
import { parseWeaponRegistry } from './weapons/weapon-registry.js';
import type { WeaponRegistry } from './weapons/weapon-registry.js';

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
  box.style.cssText = 'color:#fff;padding:16px;position:fixed;top:0;left:0;z-index:30;font:14px/1.5 monospace;white-space:pre-wrap;max-width:90vw;background:rgba(80,0,0,0.85);';
  document.body.append(box);
}

const describe = (errors: readonly ConfigError[]): readonly string[] => errors.map((e) => `${e.key}: ${e.message}`);

const NAME_KEY = 'game2.displayName';

/** Everything the online modes need from the config files, or undefined after the problem was shown. */
interface OnlineConfig {
  readonly config: MatchConfig;
  readonly rules: MatchRules;
  readonly weapons: WeaponRegistry;
}

function readOnlineConfig(config: MatchConfig): OnlineConfig | undefined {
  const points = parseSpawnPoints(spawnPointsFile);
  if (!points.ok) {
    showProblem('config/spawn-points.json is not valid:', describe(points.error));
    return undefined;
  }
  const rules = buildRules(config, points.value);
  if (!rules.ok) {
    showProblem('The match rules are not valid:', describe(rules.error));
    return undefined;
  }
  const weapons = parseWeaponRegistry(weaponsFile);
  if (!weapons.ok) {
    showProblem('config/weapons.json is not valid:', weapons.errors);
    return undefined;
  }
  return { config, rules: rules.value, weapons: weapons.value };
}

/** Puts the room code in the address, so a refresh comes back to the same room. Other parameters are kept. */
function rememberRoomInAddress(code: string): void {
  const query = new URLSearchParams(location.search);
  query.set('room', code);
  query.delete('mode');
  history.replaceState(null, '', `${location.pathname}?${query.toString()}`);
}

/** Back to the start screen: the same address without the room. */
function leaveRoom(): void {
  const query = new URLSearchParams(location.search);
  query.delete('room');
  const search = query.toString();
  location.assign(search === '' ? location.pathname : `${location.pathname}?${search}`);
}

/**
 * The first page: practise offline, create a room or join one. When the address names a room and a name is remembered,
 * the page joins that room directly (a refresh), and falls back to the start screen if that fails.
 */
async function chooseMode(): Promise<GameMode | undefined> {
  const config = parseMatchConfig(matchConfigFile);
  if (!config.ok) {
    showProblem('config/match.json is not valid:', describe(config.error));
    return undefined;
  }
  const url = readUrlParams({
    search: location.search,
    storage: sessionStorage,
    newId: () => nanoid(),
    defaultServer: chooseDefaultServer({ configured: import.meta.env.VITE_MATCH_SERVER, hostname: location.hostname, port: config.value.server.port }),
  });
  if (url.kind === 'invalid') {
    showProblem('The page address has a problem:', url.errors);
    return undefined;
  }
  const params: PageParams = url.params;
  if (params.offline) return createOfflineMode();

  const online = readOnlineConfig(config.value);
  if (online === undefined) return undefined;

  const scheduler = createTimerScheduler();
  const connect = (name: string) => (code: string, intent: JoinMode) =>
    createNetClient({
      roomId: code,
      playerId: params.player,
      sessionId: params.session,
      serverUrl: params.server,
      intent,
      name,
      rules: online.rules,
      net: online.config.net,
      hash: createDefaultHash(),
      scheduler,
      now: () => performance.now(),
      newActionId: () => nanoid(),
    });
  const attempt = (request: JoinRequest, name: string) =>
    joinRoom(request, { connect: connect(name), newCode: newRoomCode, schedule: (ms, cb) => scheduler.schedule(ms, cb), serverLabel: params.server });

  const remembered = localStorage.getItem(NAME_KEY) ?? '';
  let message = '';
  if (params.room !== undefined && displayNameProblem(remembered) === undefined) {
    const direct = await attempt({ kind: 'join', code: params.room }, remembered);
    if (direct.ok) return enterRoom(direct.session, online);
    message = direct.message;
  }

  const screen = createStartScreen(document, { name: remembered, code: params.room ?? '' });
  screen.showMessage(message);
  for (;;) {
    const choice = await screen.choose();
    if (choice.kind === 'offline') {
      screen.dispose();
      return createOfflineMode();
    }
    localStorage.setItem(NAME_KEY, choice.name);
    screen.setBusy(true, choice.kind === 'create' ? 'Creating a room…' : `Joining ${choice.code}…`);
    const result = await attempt(choice.kind === 'create' ? { kind: 'create' } : { kind: 'join', code: choice.code }, choice.name);
    if (result.ok) {
      screen.dispose();
      return enterRoom(result.session, online);
    }
    screen.setBusy(false, result.message);
  }
}

/** The page is in a room: show the lobby while it lasts and build the match mode on the joined session. */
function enterRoom(session: MatchSession, online: OnlineConfig): GameMode {
  rememberRoomInAddress(session.roomId);
  let lobby: LobbyScreen | undefined;
  if (phaseOf(session.view(), session.serverNow()) === 'lobby') {
    lobby = createLobbyScreen(document, {
      session,
      every: (ms, callback) => {
        const handle = window.setInterval(callback, ms);
        return () => window.clearInterval(handle);
      },
      // Over plain http from another PC there is no clipboard API; the rejection makes the lobby select the code instead.
      copy: async (text) => {
        if (!window.isSecureContext || navigator.clipboard === undefined) throw new Error('no clipboard');
        await navigator.clipboard.writeText(text);
      },
      onLeave: () => {
        session.close();
        leaveRoom();
      },
    });
  }
  return createMatchMode({ session, net: online.config.net, ui: online.config.ui, weapons: online.weapons, lobby });
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const hudRoot = document.querySelector<HTMLElement>('#hud-root');
  if (canvas === null || hudRoot === null) throw new Error('index.html is missing #game or #hud-root');

  const config = resolveMovementConfig(undefined);
  if (!config.ok) throw new Error(`Invalid movement config: ${config.error.map((e) => `${e.key}: ${e.message}`).join('; ')}`);

  // The spawn point and the sounds download while the player picks a mode. Each failure shows where its result is used, as before.
  const spawnDownload = startEarly(async () => {
    const spawnResponse = await fetch('/assets/spawn.json');
    if (!spawnResponse.ok) throw new Error(`Could not load /assets/spawn.json (HTTP ${spawnResponse.status}). Run "pnpm assets:prepare".`);
    return (await spawnResponse.json()) as { x: number; z: number };
  });
  const readSound = async (file: string): Promise<ArrayBuffer> => {
    const response = await fetch(`/assets/audio/${file}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.arrayBuffer();
  };
  const soundDownloads = new Map(cueFiles().map((file) => [file, startEarly(() => readSound(file))] as const));
  const mode = await chooseMode();
  if (mode === undefined) return;

  const spawn = await spawnDownload;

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
    // `?ktx2=0` loads the plain pictures instead of the compressed ones, and `?meshopt=0` the uncompressed models, for comparing.
    options: {
      ...DEFAULT_CLIENT_OPTIONS,
      compressedTextures: new URLSearchParams(location.search).get('ktx2') !== '0',
      compressedMeshes: new URLSearchParams(location.search).get('meshopt') !== '0',
    },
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
        // Each early download is handed out once: decoding takes over its bytes.
        read: (file) => {
          const early = soundDownloads.get(file);
          soundDownloads.delete(file);
          return early ?? readSound(file);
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
