import type { ByteSource, MatchSession } from '@game2/contracts';
import { buildRules, parseMatchConfig, parseSpawnPoints } from '@game2/match-app';
import type { ConfigError, JoinMode, MatchConfig, MatchRules } from '@game2/match-app';
import { createDefaultHash, createNetClient, createTimerScheduler } from '@game2/net-client';
import { createRapierWorldFactory } from '@game2/physics-rapier';
import { resolveMovementConfig } from '@game2/sim';
// Ids come from nanoid, not crypto.randomUUID: a page opened from another PC over plain http (http://192.168.x.x)
// is not a secure context, and browsers leave randomUUID out there. nanoid uses crypto.getRandomValues, which works.
import { nanoid } from 'nanoid';
import { DefaultLoadingManager } from 'three';
import matchConfigFile from '../../../config/match.json';
import spawnPointsFile from '../../../config/spawn-points.json';
import qualityFile from '../../../config/quality.json';
import menuCameraFile from '../../../config/menu-camera.json';
import testRouteFile from '../../../config/test-route.json';
import weaponsFile from '../../../config/weapons.json';
import { openAssetPacks } from './assets/asset-packs.js';
import type { AssetPacks } from './assets/asset-packs.js';
import { createDownloadMeter, describeDownload } from './assets/download-meter.js';
import { cueFiles } from './audio/sound-cues.js';
import { createVolumeControl, loadVolume, persistVolume } from './audio/volume.js';
import { createWebSoundPlayer } from './audio/web-sound-player.js';
import { DEFAULT_CLIENT_OPTIONS } from './client-options.js';
import { chooseDefaultServer } from './default-server.js';
import { startGame } from './game.js';
import { createLoadProgress } from './hud/load-progress.js';
import type { LoadProgress, LoadReporter, ProgressView } from './hud/load-progress.js';
import type { EntrancePanels } from './hud/panel-handle.js';
import { createTacticalLoader } from './hud/tactical-loader.js';
import { createLobbyScreen } from './hud/lobby-screen.js';
import type { LobbyScreen } from './hud/lobby-screen.js';
import type { ChosenMode, GameMode } from './modes/game-mode.js';
import { parseQualityConfig } from './quality/quality-config.js';
import { createQualityController } from './quality/quality-controller.js';
import { FIRST_RUN_PRESET, createStorageStore, loadQualityPreferences, persistQualityChoice } from './quality/quality-preferences.js';
import { createMatchMode } from './modes/match-mode.js';
import { phaseOf } from './modes/match-phase.js';
import { createOfflineMode } from './modes/offline-mode.js';
import { joinRoom } from './start/join-room.js';
import type { JoinRequest } from './start/join-room.js';
import { newRoomCode } from './start/room-code.js';
import { createStartScreen, displayNameProblem } from './start/start-screen.js';
import type { EntrancePanelHandles, StartScreen } from './start/start-screen.js';
import { readUrlParams } from './url-params.js';
import type { PageParams } from './url-params.js';
import { parseMenuCameraConfig } from './view/menu-camera.js';
import { parseTestRoute } from './view/test-route.js';
import { parseWeaponRegistry } from './weapons/weapon-registry.js';
import type { WeaponDef, WeaponRegistry } from './weapons/weapon-registry.js';

const QUALITY_STORAGE_KEY = 'game2.quality';
const VOLUME_STORAGE_KEY = 'game2.volume';
/**
 * Every asset URL goes through three's loading manager, models and pictures as well as the files read here directly, so
 * a file from a downloaded asset pack is read from memory and every other file from the server.
 */
const assetUrl = (url: string): string => DefaultLoadingManager.resolveURL(url);

/** Reads files over HTTP from a base URL. */
function createHttpByteSource(baseUrl: string): ByteSource {
  return {
    async read(name: string): Promise<Uint8Array> {
      const response = await fetch(assetUrl(`${baseUrl}/${name}`));
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${baseUrl}/${name}`);
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}

/** Reads one file of assets/audio. */
async function readAudioFile(file: string): Promise<ArrayBuffer> {
  const response = await fetch(assetUrl(`/assets/audio/${file}`));
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.arrayBuffer();
}

/** Share of the loading bar that the download of the start packs fills; the game's own stages share the rest. */
const DOWNLOAD_SHARE = 0.7;
/** The download text is refreshed at most this often, not for every piece that arrives. */
const DOWNLOAD_REFRESH_MS = 200;

/**
 * Downloads the packs the game needs to start, one after the other so each has the whole connection, and shows on the
 * loading bar how much has arrived, the speed and the time left. Then starts the background packs, also one at a time.
 * A pack that fails is skipped: its files then load one by one when the game asks for them.
 */
async function downloadPacks(packs: AssetPacks, progress: LoadProgress): Promise<{ readonly background: Promise<void> }> {
  const startPacks = packs.packs.filter((pack) => !pack.background);
  const meter = createDownloadMeter(
    startPacks.reduce((sum, pack) => sum + pack.bytes, 0),
    () => performance.now(),
  );
  let shownAt = -Infinity;
  for (const [index, pack] of startPacks.entries()) {
    const show = (force: boolean): void => {
      const now = performance.now();
      if (!force && now - shownAt < DOWNLOAD_REFRESH_MS) return;
      shownAt = now;
      const reading = meter.read();
      const speed = reading.bytesPerSecond === undefined ? '' : ` (${(reading.bytesPerSecond / 1e6).toFixed(1)} MB/s)`;
      // The detail only changes with the pack: the full-screen loader logs each new detail line.
      progress.setProgress(
        reading.total > 0 ? (reading.received / reading.total) * DOWNLOAD_SHARE : DOWNLOAD_SHARE,
        `DOWNLOADING ${describeDownload(reading).toUpperCase()}${speed.toUpperCase()}`,
        `Receiving pack ${index + 1} of ${startPacks.length}: ${pack.name}`,
      );
    };
    show(true);
    try {
      await packs.load(pack.name, (bytes) => {
        meter.add(bytes);
        show(false);
      });
    } catch (cause) {
      console.warn(`The ${pack.name} pack could not be used, loading its files one by one: ${String(cause)}`);
    }
  }
  progress.setProgress(DOWNLOAD_SHARE, 'DOWNLOAD COMPLETE // BUILDING THE ISLAND', 'Unpacked in memory, preparing models and textures...');
  const background = (async () => {
    for (const pack of packs.packs.filter((p) => p.background)) {
      try {
        await packs.load(pack.name);
      } catch (cause) {
        console.warn(`The ${pack.name} pack could not be used, loading its files one by one: ${String(cause)}`);
      }
    }
  })();
  return { background };
}

/**
 * Starts downloading the files now. `take` hands each download over once, because decoding a sound detaches its bytes;
 * a file taken again, or one not in the list, is read anew. A failed download fails when it is taken.
 */
function preloadFiles(files: readonly string[], read: (file: string) => Promise<ArrayBuffer>): { take(file: string): Promise<ArrayBuffer> } {
  const pending = new Map<string, Promise<ArrayBuffer>>();
  for (const file of files) {
    const download = read(file);
    download.catch(() => undefined);
    pending.set(file, download);
  }
  return {
    take(file) {
      const download = pending.get(file);
      pending.delete(file);
      return download ?? read(file);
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
/** Set once the player has seen the How to play guide, so it opens by itself only on a first visit. */
const GUIDE_SEEN_KEY = 'game2.guideSeen';

/** The guide opens by itself on Home until it has been seen once (`?guide=1` always opens it). Storage errors are ignored. */
function firstVisitGuide(): { readonly autoOpen: boolean; readonly onSeen: () => void } {
  let seen = false;
  try {
    seen = localStorage.getItem(GUIDE_SEEN_KEY) !== null;
  } catch {
    /* no storage: treat as seen, so it never nags */
    seen = true;
  }
  const asked = new URLSearchParams(location.search).get('guide') === '1';
  return {
    autoOpen: asked || !seen,
    onSeen: () => {
      try {
        localStorage.setItem(GUIDE_SEEN_KEY, '1');
      } catch {
        /* kept for this visit only */
      }
    },
  };
}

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

/** The weapon for practice play. Practice does not stop for a bad weapons file: the badge then shows a name alone. */
function practiceWeapon(): WeaponDef | undefined {
  const parsed = parseWeaponRegistry(weaponsFile);
  return parsed.ok ? parsed.value.current() : undefined;
}

/** Puts the room code in the address, so a refresh comes back to the same room. Other parameters are kept. */
function rememberRoomInAddress(code: string): void {
  const query = new URLSearchParams(location.search);
  query.set('room', code);
  query.delete('mode');
  history.replaceState(null, '', `${location.pathname}?${query.toString()}`);
}

/** The room is left: the address no longer names it, so a refresh lands on Home. Other parameters are kept. */
function forgetRoomInAddress(): void {
  const query = new URLSearchParams(location.search);
  query.delete('room');
  const search = query.toString();
  history.replaceState(null, '', search === '' ? location.pathname : `${location.pathname}?${search}`);
}

/** What the page and the game tell each other about the entrance. One per page load, made in `main`. */
interface EntranceLink {
  /** The entrance shell, once `chooseMode` has made it. */
  screen: StartScreen | undefined;
  /** The Settings and Credits panels, once the game has made them. */
  panels: EntrancePanels | undefined;
  /** The island was drawn on the canvas before the shell existed. */
  backdropReady: boolean;
  readonly reducedMotion: boolean;
  readonly hudRoot: HTMLElement;
}

/** Opens a panel the game hands out later than the shell is made; before that, a press does nothing. */
const lazyPanels = (link: EntranceLink): EntrancePanelHandles => ({
  open: (which, onClose) => {
    const panel = link.panels?.[which];
    if (panel === undefined) {
      onClose?.();
      return;
    }
    if (onClose !== undefined) {
      const stop = panel.onClose(() => {
        stop();
        onClose();
      });
    }
    panel.open();
  },
});

/** A mode with the promise that ends it. `leave` ends it from the page (the lobby's Leave, the final screen, Settings). */
function withLeave(mode: GameMode, onLeave?: () => void): ChosenMode {
  let resolve: () => void = () => undefined;
  const left = new Promise<void>((done) => {
    resolve = done;
  });
  let gone = false;
  const leave = (): void => {
    if (gone) return;
    gone = true;
    onLeave?.();
    resolve();
  };
  return { mode, left, leave };
}

/** Picks the mode for the first visit and again each time the player comes back to Home. */
interface ModeChooser {
  /** The first choice: the loading screen, then Home, or a direct join or `?mode=offline` from the address. */
  first(): Promise<ChosenMode | undefined>;
  /** Back from a game: Home at once, over the island that is drawn already. */
  next(): Promise<ChosenMode | undefined>;
}

/**
 * The first page: practise offline, create a room or join one. When the address names a room and a name is remembered,
 * the page joins that room directly (a refresh), and falls back to the start screen if that fails. The island loads
 * meanwhile; `progress` says how far, and the lobby shows it.
 */
function createModeChooser(progress: LoadProgress, entrance: EntranceLink): ModeChooser {
  let params: PageParams | undefined;
  let matchConfig: MatchConfig | undefined;
  let online: OnlineConfig | undefined;
  const scheduler = createTimerScheduler();

  const onlineConfig = (): OnlineConfig | undefined => {
    if (online === undefined && matchConfig !== undefined) online = readOnlineConfig(matchConfig);
    return online;
  };

  const attempt = (page: PageParams, config: OnlineConfig, request: JoinRequest, name: string) => {
    const connect = (code: string, intent: JoinMode) =>
      createNetClient({
        roomId: code,
        playerId: page.player,
        sessionId: page.session,
        serverUrl: page.server,
        intent,
        name,
        rules: config.rules,
        net: config.config.net,
        hash: createDefaultHash(),
        scheduler,
        now: () => performance.now(),
        newActionId: () => nanoid(),
      });
    return joinRoom(request, { connect, newCode: newRoomCode, schedule: (ms, cb) => scheduler.schedule(ms, cb), serverLabel: page.server });
  };

  /** The menu loop: waits for a choice, joins when it is online, and shows the reason when that fails. */
  const pick = async (screen: StartScreen, page: PageParams, release: () => void): Promise<ChosenMode | undefined> => {
    for (;;) {
      const choice = await screen.choose();
      if (choice.kind === 'offline') {
        screen.raiseDip();
        release();
        return withLeave(createOfflineMode({ weapon: practiceWeapon() }));
      }
      const config = onlineConfig();
      if (config === undefined) {
        release();
        return undefined;
      }
      localStorage.setItem(NAME_KEY, choice.name);
      screen.setBusy(true, choice.kind === 'create' ? 'Creating a room…' : `Joining ${choice.code}…`);
      const result = await attempt(page, config, choice.kind === 'create' ? { kind: 'create' } : { kind: 'join', code: choice.code }, choice.name);
      if (result.ok) {
        release();
        // With a lobby the match starts after its countdown; the dip is for a match that starts at once.
        return enterRoom(result.session, config, progress, () => screen.raiseDip());
      }
      screen.setBusy(false, result.message);
    }
  };

  return {
    async first() {
      const config = parseMatchConfig(matchConfigFile);
      if (!config.ok) {
        showProblem('config/match.json is not valid:', describe(config.error));
        return undefined;
      }
      matchConfig = config.value;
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
      const page = url.params;
      params = page;

      // The shell is always a follower of the load progress, from here until the game starts, so the full-screen loader never
      // appears. When a mode is chosen without the menu (`?mode=offline`, a direct join) the shell stays until the island is loaded.
      const remembered = localStorage.getItem(NAME_KEY) ?? '';
      const screen = createStartScreen(document, {
        name: remembered,
        code: page.room ?? '',
        reducedMotion: entrance.reducedMotion,
        hudRoot: entrance.hudRoot,
        panels: lazyPanels(entrance),
        guide: firstVisitGuide(),
      });
      entrance.screen = screen;
      if (entrance.backdropReady) screen.backdropReady();
      let loaded = false;
      let released = false;
      const view: ProgressView = {
        setProgress(share, stage) {
          if (share >= 1) loaded = true;
          if (released && loaded) screen.dispose();
          else screen.setProgress(share, stage);
        },
        setLoadFailed: () => screen.setLoadFailed(),
      };
      const stopFollowing = progress.follow(view);
      /** The shell is no longer needed: it goes now, or as soon as the island is loaded. */
      const release = (): void => {
        released = true;
        if (loaded) {
          stopFollowing();
          screen.dispose();
        }
      };
      if (page.offline) {
        release();
        return withLeave(createOfflineMode({ weapon: practiceWeapon() }));
      }

      const configs = onlineConfig();
      if (configs === undefined) {
        screen.dispose();
        return undefined;
      }

      let message = '';
      if (page.room !== undefined && displayNameProblem(remembered) === undefined) {
        const direct = await attempt(page, configs, { kind: 'join', code: page.room }, remembered);
        if (direct.ok) {
          release();
          return enterRoom(direct.session, configs, progress);
        }
        message = direct.message;
      }
      screen.showMessage(message);
      return pick(screen, page, release);
    },

    async next() {
      const page = params;
      if (page === undefined) return undefined;
      const screen = createStartScreen(document, {
        name: localStorage.getItem(NAME_KEY) ?? '',
        code: '',
        reducedMotion: entrance.reducedMotion,
        hudRoot: entrance.hudRoot,
        panels: lazyPanels(entrance),
        startAt: 'home',
      });
      entrance.screen = screen;
      return pick(screen, page, () => screen.dispose());
    },
  };
}
/** The page is in a room: show the lobby (with how far the island has loaded) while it lasts and build the match mode on the joined session. */
function enterRoom(session: MatchSession, online: OnlineConfig, progress: LoadProgress, onNoLobby?: () => void): ChosenMode {
  rememberRoomInAddress(session.roomId);
  let lobby: LobbyScreen | undefined;
  let stopFollowing: (() => void) | undefined;
  // Leaving goes back to Home; the game disposes the mode, which closes the session and removes the lobby.
  let leave: () => void = () => undefined;
  // Also used when the host opens the room again for a new game after the end.
  const newLobby = (): LobbyScreen =>
    createLobbyScreen(document, {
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
      onLeave: () => leave(),
    });
  if (phaseOf(session.view(), session.serverNow()) === 'lobby') {
    lobby = newLobby();
    stopFollowing = progress.follow(lobby);
  } else {
    onNoLobby?.();
  }
  const chosen = withLeave(createMatchMode({ session, net: online.config.net, ui: online.config.ui, weapons: online.weapons, lobby, newLobby, onLeave: () => leave() }), () => {
    stopFollowing?.();
    forgetRoomInAddress();
  });
  leave = chosen.leave;
  return chosen;
}

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const hudRoot = document.querySelector<HTMLElement>('#hud-root');
  if (canvas === null || hudRoot === null) throw new Error('index.html is missing #game or #hud-root');

  if (new URLSearchParams(location.search).get('loader') === 'preview') {
    const preview = createTacticalLoader(document, document.body);
    const stages = [
      { t: 0.15, title: 'SYNCHRONIZING SATELLITE UPLINK', detail: 'Establishing 256-bit encrypted telemetry stream...' },
      { t: 0.35, title: 'DOWNLINKING SECTOR TOPOLOGY', detail: 'Parsing glTF 3D terrain and KTX2 textures...' },
      { t: 0.55, title: 'COMPUTING RAPIER-3D COLLISION TRIMESH', detail: 'Processing 102,683 triangles into BVH acceleration structures...' },
      { t: 0.75, title: 'CALIBRATING ATMOSPHERE & FOLIAGE BIOME', detail: 'Deploying HDR sky illumination & flora shaders...' },
      { t: 0.9, title: 'ARMING WEAPON PLATFORMS', detail: 'Calibrating M16 assault weapon rig and optics...' },
      { t: 1.0, title: 'DEPLOYMENT AUTHORIZED', detail: 'All systems green. Commencing insertion.' },
    ];
    let idx = 0;
    const interval = setInterval(() => {
      const stage = stages[idx];
      if (stage) {
        preview.setProgress(stage.t, stage.title, stage.detail);
        idx += 1;
        if (idx >= stages.length) {
          clearInterval(interval);
          setTimeout(() => void preview.finish(), 1500);
        }
      }
    }, 1100);
    return;
  }

  const config = resolveMovementConfig(undefined);
  if (!config.ok) throw new Error(`Invalid movement config: ${config.error.map((e) => `${e.key}: ${e.message}`).join('; ')}`);

  // The test route is a debug tool: a bad file shows a problem on the page but does not stop the game.
  const testRoute = parseTestRoute(testRouteFile);
  if (!testRoute.ok) showProblem('config/test-route.json is not valid:', testRoute.error);
  // The menu camera is a look only: a bad file shows a problem and the default orbit is used.
  const menuOrbit = parseMenuCameraConfig(menuCameraFile);
  if (!menuOrbit.ok) showProblem('config/menu-camera.json is not valid:', menuOrbit.error);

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

  // The island loads from the moment the page opens, behind the start screen and then the lobby, so the match can start
  // as soon as the countdown ends. The lobby shows how far it has got. With no lobby to wait in (practice offline, or a
  // match that is already running) the full-screen loader shows whatever is left once the player has chosen.
  let spawn: { x: number; z: number } | undefined;
  const progress = createLoadProgress(() => {
    const at = spawn;
    return createTacticalLoader(document, document.body, {
      sectorName: 'SECTOR 04 // ATOLL ISLAND',
      missionTitle: 'OPERATION KIROWEEN // TACTICAL DROP',
      ...(at === undefined ? {} : { dropCoordinates: `${at.x.toFixed(1)}m E, ${at.z.toFixed(1)}m N` }),
    });
  });
  const entrance: EntranceLink = {
    screen: undefined,
    panels: undefined,
    backdropReady: false,
    reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    hudRoot,
  };
  // The entrance shell follows the progress from the start, so `showLoader` is never needed and the full-screen loader stays down.
  const chooser = createModeChooser(progress, entrance);
  const modeChoice = chooser.first();
  // The loudness chosen in Settings, kept between visits.
  const volumeStore = createStorageStore(() => localStorage, VOLUME_STORAGE_KEY);
  const volume = createVolumeControl(loadVolume(volumeStore, DEFAULT_CLIENT_OPTIONS.masterVolume));
  persistVolume(volume, volumeStore);

  // Two downloads instead of dozens: the pack the game needs to start, then, in the background, the rest. `?packs=0`
  // loads every file on its own, as do builds whose assets were prepared without packs.
  const packs =
    new URLSearchParams(location.search).get('packs') === '0'
      ? undefined
      : await openAssetPacks('/asset-packs.json', { fetch: (input, init) => fetch(input, init), pageUrl: location.href, createObjectUrl: (blob) => URL.createObjectURL(blob) });
  let extrasReady: Promise<void> | undefined;
  // Without packs the game's stages fill the whole bar; with them, the part after the download.
  let gameLoader: LoadReporter = progress;
  if (packs !== undefined) {
    DefaultLoadingManager.setURLModifier((url) => packs.resolve(url));
    extrasReady = (await downloadPacks(packs, progress)).background;
    gameLoader = {
      setProgress: (share, title, detail) => progress.setProgress(DOWNLOAD_SHARE + (1 - DOWNLOAD_SHARE) * share, title, detail),
      finish: () => progress.finish(),
      dispose: () => progress.dispose(),
    };
  }
  // The sound files are read now too; the sound player takes them over when the game starts.
  const sounds = preloadFiles(cueFiles(), readAudioFile);

  try {
    const spawnResponse = await fetch(assetUrl('/assets/spawn.json'));
    if (!spawnResponse.ok) throw new Error(`Could not load /assets/spawn.json (HTTP ${spawnResponse.status}). Run "pnpm assets:prepare".`);
    spawn = (await spawnResponse.json()) as { x: number; z: number };
    // The page itself finishes loading (and shows the start screen) before the heavy work begins.
    if (document.readyState !== 'complete') await new Promise((resolve) => window.addEventListener('load', resolve, { once: true }));

    const game = startGame({
      quality,
      // `?ktx2=0` loads the plain pictures instead of the compressed ones, for comparing the two.
      options: { ...DEFAULT_CLIENT_OPTIONS, compressedTextures: new URLSearchParams(location.search).get('ktx2') !== '0', compressedMeshes: new URLSearchParams(location.search).get('meshopt') !== '0' },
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
      mode: modeChoice,
      nextMode: () => chooser.next(),
      volume,
      settingsDefaults: { preset: FIRST_RUN_PRESET, volume: DEFAULT_CLIENT_OPTIONS.masterVolume },
      reducedMotion: entrance.reducedMotion,
      ...(menuOrbit.ok ? { menuOrbit: menuOrbit.value } : {}),
      onPanels: (panels) => {
        entrance.panels = panels;
      },
      onBackdropReady: () => {
        entrance.backdropReady = true;
        entrance.screen?.backdropReady();
      },
      onFirstFrame: () => entrance.screen?.lowerDip(),
      loader: gameLoader,
      ...(extrasReady === undefined ? {} : { extrasReady }),
      createSoundPlayer: ({ masterVolume, warn }) =>
        createWebSoundPlayer({
          context: new AudioContext(),
          read: (file) => sounds.take(file),
          random: Math.random,
          masterVolume,
          warn,
        }),
    });
    await game;
  } catch (cause) {
    // The lobby says so too, instead of waiting for an island that will not come.
    progress.dispose();
    throw cause;
  }
}

main().catch((cause: unknown) => {
  const message = `Startup failed: ${String(cause)}`;
  console.error(message);
  showProblem(message, []);
});
