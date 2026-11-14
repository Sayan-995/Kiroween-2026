import type { ByteSource } from '@game2/contracts';
import { validateZoneConfig, zoneConfigSha256 } from '@game2/expedition';
import { createRapierWorldFactory } from '@game2/physics-rapier';
import { resolveMovementConfig } from '@game2/sim';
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

  const zonesResponse = await fetch('/assets/expedition/zones.json');
  if (!zonesResponse.ok) throw new Error(`Could not load /assets/expedition/zones.json (HTTP ${zonesResponse.status}). Run "pnpm assets:prepare".`);
  const zoneConfigBytes = new Uint8Array(await zonesResponse.arrayBuffer());
  let zonesInput: unknown;
  try {
    zonesInput = JSON.parse(new TextDecoder().decode(zoneConfigBytes));
  } catch {
    throw new Error('Could not parse /assets/expedition/zones.json.');
  }
  const zones = validateZoneConfig(zonesInput);
  if (!zones.ok) throw new Error(`Invalid expedition zones: ${zones.error.message}`);
  const cove = zones.value.zones.find((zone) => zone.id === 'shipwreck-cove');
  const spawn = cove?.points.find((point) => point.id === 'spawn');
  if (spawn === undefined) throw new Error('Shipwreck Cove spawn point is missing from /assets/expedition/zones.json.');
  const zoneConfigHash = zoneConfigSha256(zoneConfigBytes);

  await startGame({
    win: window,
    doc: document,
    canvas,
    hudRoot,
    bytes: createHttpByteSource('/assets/terrain'),
    clock: { nowMs: () => performance.now() },
    worldFactory: createRapierWorldFactory(),
    movementConfig: config.value,
    zones: zones.value,
    zoneConfigBytes,
    zoneConfigHash,
    spawnPoint: { x: spawn.at.x / 100, z: spawn.at.z / 100 },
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
