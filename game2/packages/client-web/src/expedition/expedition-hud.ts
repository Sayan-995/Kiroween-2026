import type { DomainEvent, Rejection, RuleInt, ZoneConfig } from '@game2/contracts';
import type { Hud } from '../hud/hud.js';
import type { PresentationObserver } from './presentation.js';

export interface ExpeditionHud {
  readonly observer: PresentationObserver;
  recordTick(tick: RuleInt, stateHash: string | null, events: readonly DomainEvent[]): void;
  showRejection(rejection: Rejection): void;
  refresh(): void;
}

function formatTime(tick: number, fixedStepHz: number): string {
  const seconds = Math.floor(tick / fixedStepHz);
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
}

function zoneIdFromEvent(event: DomainEvent): string | null {
  if (event.type === 'core/zone-entered') {
    const payload = event.payload as { readonly member?: unknown; readonly zone?: unknown };
    return payload.member === 'p1' && typeof payload.zone === 'string' ? payload.zone : null;
  }
  if (event.type === 'core/zone-left') {
    const payload = event.payload as { readonly member?: unknown };
    return payload.member === 'p1' ? '' : null;
  }
  return null;
}

/** Adapts presentation-only match information onto the retained HUD. */
export function createExpeditionHud(hud: Hud, zones: ZoneConfig, fixedStepHz: number, nowMs: () => number): ExpeditionHud {
  const names = new Map(zones.zones.map((zone) => [zone.id as string, zone.name]));
  let tick = 0;
  let stateHash: string | null = null;
  let zoneName: string | null = null;
  let eventTypes: readonly string[] = [];
  let eventCount = 0;
  let toast: { readonly text: string; readonly untilMs: number } | null = null;

  const update = (): void => {
    const activeToast = toast !== null && nowMs() < toast.untilMs ? toast.text : null;
    if (toast !== null && activeToast === null) toast = null;
    hud.setExpedition({
      title: 'Astrolabe Island',
      time: formatTime(tick, fixedStepHz),
      zoneName,
      tick,
      stateHash,
      eventCount,
      eventTypes,
      rejection: activeToast,
    });
  };

  return {
    observer: {
      onEvent(event: DomainEvent): void {
        const zone = zoneIdFromEvent(event);
        if (zone === null) return;
        zoneName = zone === '' ? null : names.get(zone) ?? null;
      },
    },
    recordTick(nextTick: RuleInt, hash: string | null, events: readonly DomainEvent[]): void {
      tick = nextTick;
      eventCount = events.length;
      eventTypes = [...eventTypes, ...events.map((event) => event.type)].slice(-10);
      if (hash !== null) stateHash = hash;
      update();
    },
    showRejection(rejection: Rejection): void {
      toast = { text: rejection.message, untilMs: nowMs() + 2000 };
      update();
    },
    refresh(): void {
      update();
    },
  };
}
