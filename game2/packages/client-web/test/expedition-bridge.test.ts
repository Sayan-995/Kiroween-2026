import type { Command, DomainEvent, InputFrame, PlayerState, TickRecord, ZoneConfig } from '@game2/contracts';
import { createMemoryLogStore, validateZoneConfig } from '@game2/expedition';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createExpeditionHud } from '../src/expedition/expedition-hud.js';
import { createMatchBridge, poseFromClientState, seedFromSearch } from '../src/expedition/match-bridge.js';
import { createPresentationRegistry } from '../src/expedition/presentation.js';
import { createZoneOverlay } from '../src/expedition/zone-overlay.js';
import type { Hud, ExpeditionHudData } from '../src/hud/hud.js';

const zonesPath = fileURLToPath(new URL('../../../config/expedition/zones.json', import.meta.url));
const player: PlayerState = { tick: 1, position: { x: 1.005, y: -1.005, z: 2.004 }, velocity: { x: 3, y: 0, z: 4 }, grounded: true, respawns: 0 };
const input: InputFrame = { moveX: 0, moveZ: 1, jump: false, yaw: 1.2345, sprint: true, fire: false, reload: false };

async function approvedZones(): Promise<{ readonly zones: ZoneConfig; readonly bytes: Uint8Array }> {
  const bytes = new Uint8Array(await readFile(zonesPath));
  const parsed = validateZoneConfig(JSON.parse(new TextDecoder().decode(bytes)) as unknown);
  if (!parsed.ok) throw new Error(parsed.error.message);
  return { zones: parsed.value, bytes };
}

describe('expedition match bridge', () => {
  it('quantises client player state and has a deterministic seed query path', () => {
    expect(poseFromClientState(player, input)).toMatchObject({
      member: 'p1', feet: { x: 101, y: -101, z: 200 }, yaw: 1235, grounded: true, speedCmPerS: 500, sprint: true, slowWalk: false,
    });
    const random = { getRandomValues: (values: Uint32Array): Uint32Array => { values[0] = 12; return values; } };
    expect(seedFromSearch('?seed=astrolabe', random)).toBe(seedFromSearch('?seed=astrolabe', random));
    expect(seedFromSearch('', random)).toBe(12);
  });

  it('translates weapon events, presents events, and routes immediate rejections', async () => {
    const { zones, bytes } = await approvedZones();
    const log = createMemoryLogStore();
    const events: DomainEvent[] = [];
    const rejections: string[] = [];
    const bridge = await createMatchBridge({
      zoneConfig: zones,
      zoneConfigBytes: bytes,
      search: '?seed=known',
      random: { getRandomValues: (values) => values },
      presentation: createPresentationRegistry([{ onEvent: (event) => events.push(event) }]),
      onTick: () => undefined,
      onRejection: (rejection) => rejections.push(rejection.code),
      log,
    });
    expect(bridge.ok).toBe(true);
    if (!bridge.ok) throw new Error(bridge.error.message);
    bridge.value.submit({ type: 'unknown/action', actor: 'p1' as Command['actor'], payload: {} });
    await bridge.value.step(player, input, ['shot', 'reload-start', 'reload-end', 'dry-fire']);
    const records: TickRecord[] = [];
    for await (const record of log.reader().records()) records.push(record);
    expect(records[0]?.commands.map((command) => command.payload)).toEqual([
      { action: 'shot' }, { action: 'reload-start' }, { action: 'reload-end' }, { action: 'dry-fire' },
    ]);
    expect(events.map((event) => event.type)).toContain('core/poses-recorded');
    expect(rejections).toEqual(['UNKNOWN_COMMAND']);
  });

  it('stops presentation when a tick cannot be persisted', async () => {
    const { zones, bytes } = await approvedZones();
    let appends = 0;
    const events: DomainEvent[] = [];
    const bridge = await createMatchBridge({
      zoneConfig: zones,
      zoneConfigBytes: bytes,
      search: '?seed=known',
      random: { getRandomValues: (values) => values },
      presentation: createPresentationRegistry([{ onEvent: (event) => events.push(event) }]),
      onTick: () => undefined,
      onRejection: () => undefined,
      log: {
        append: async () => {
          appends += 1;
          if (appends > 1) throw new Error('disk full');
        },
        reader: () => { throw new Error('not reached'); },
      },
    });
    if (!bridge.ok) throw new Error(bridge.error.message);
    await expect(bridge.value.step(player, input, [])).rejects.toThrow('disk full');
    expect(events).toEqual([]);
  });

  it('formats the expedition HUD and constructs a toggled zone overlay', async () => {
    const { zones } = await approvedZones();
    let data: ExpeditionHudData | undefined;
    const hud: Hud = {
      update: () => undefined,
      setExpedition: (next) => { data = next; },
      toggle: () => undefined,
      setHint: () => undefined,
      addWarning: () => undefined,
      fatal: () => undefined,
    };
    let now = 0;
    const expeditionHud = createExpeditionHud(hud, zones, 60, () => now);
    expeditionHud.observer.onEvent({ type: 'core/zone-entered', payload: { member: 'p1', zone: 'shipwreck-cove' } });
    expeditionHud.recordTick(60 as never, 'abc123', [{ type: 'core/poses-recorded', payload: {} }]);
    expect(data).toMatchObject({ title: 'Astrolabe Island', time: '00:01', zoneName: 'Shipwreck Cove', stateHash: 'abc123', eventCount: 1 });
    expeditionHud.showRejection({ code: 'DENIED', message: 'Not now', command: { type: 'core/weapon-action', actor: 'p1' as Command['actor'], payload: {} } });
    expect(data?.rejection).toBe('Not now');
    now = 2000;
    expeditionHud.refresh();
    expect(data?.rejection).toBeNull();

    const overlay = createZoneOverlay(zones, { raycast: () => null } as never);
    expect(overlay.root.visible).toBe(false);
    expect(overlay.root.children.length).toBeGreaterThan(0);
    overlay.toggle();
    expect(overlay.root.visible).toBe(true);
    overlay.dispose();
  });
});
