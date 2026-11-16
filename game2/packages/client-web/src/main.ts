import type { ByteSource } from '@game2/contracts';
import { createRapierWorldFactory } from '@game2/physics-rapier';
import { resolveMovementConfig } from '@game2/sim';
import { createWebSoundPlayer } from './audio/web-sound-player.js';
import { startGame } from './game.js';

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

async function main(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game');
  const hudRoot = document.querySelector<HTMLElement>('#hud-root');
  if (canvas === null || hudRoot === null) throw new Error('index.html is missing #game or #hud-root');

  const config = resolveMovementConfig(undefined);
  if (!config.ok) throw new Error(`Invalid movement config: ${config.error.map((e) => `${e.key}: ${e.message}`).join('; ')}`);

  const spawnResponse = await fetch('/assets/spawn.json');
  if (!spawnResponse.ok) throw new Error(`Could not load /assets/spawn.json (HTTP ${spawnResponse.status}). Run "pnpm assets:prepare".`);
  const spawn = (await spawnResponse.json()) as { x: number; z: number };

  await startGame({
    win: window,
    doc: document,
    canvas,
    hudRoot,
    bytes: createHttpByteSource('/assets/terrain'),
    clock: { nowMs: () => performance.now() },
    worldFactory: createRapierWorldFactory(),
    movementConfig: config.value,
    spawnPoint: spawn,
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
  const box = document.createElement('pre');
  box.textContent = message;
  box.style.cssText = 'color:#fff;padding:16px;position:fixed;top:0;left:0';
  document.body.append(box);
});
