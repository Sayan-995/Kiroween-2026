import type { PlayerState } from '@game2/contracts';
import type { WeaponState } from '@game2/sim';

export interface HudData {
  readonly state: PlayerState;
  readonly weapon: WeaponState;
  /** Reload progress from 0 to 1 while reloading. */
  readonly reloadProgress: number;
  readonly sprinting: boolean;
  readonly reserveCapacity: number;
  readonly infiniteReserve: boolean;
  readonly fps: number;
  readonly triangles: number;
}

export interface ExpeditionHudData {
  readonly title: string;
  readonly time: string;
  readonly zoneName: string | null;
  readonly tick: number;
  readonly stateHash: string | null;
  readonly eventCount: number;
  readonly eventTypes: readonly string[];
  readonly rejection: string | null;
}

export interface Hud {
  update(data: HudData): void;
  setExpedition(data: ExpeditionHudData): void;
  /** Shows or hides the debug panel (position, speed, ...). The ammo counter and the crosshair stay. */
  toggle(): void;
  /** Persistent hint, for example "Click the game to look around". Empty text hides it. */
  setHint(text: string): void;
  /** Adds a non-fatal problem line (for example a failed model load). */
  addWarning(text: string): void;
  /** Stops the game visibly with a message. */
  fatal(text: string): void;
}

function styled<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, css: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  element.style.cssText = css;
  return element;
}

export function createHud(doc: Document, root: HTMLElement): Hud {
  const stats = styled(doc, 'pre', 'position:absolute;top:8px;left:8px;margin:0;font:12px/1.4 monospace;background:rgba(0,0,0,0.45);padding:6px 8px;border-radius:4px;');
  stats.id = 'hud-stats';

  // Crosshair: four short bars around the centre.
  const crosshair = styled(doc, 'div', 'position:absolute;left:50%;top:50%;width:0;height:0;');
  crosshair.id = 'hud-crosshair';
  const bar = (css: string): HTMLDivElement => styled(doc, 'div', `position:absolute;background:#fff;box-shadow:0 0 2px #000;${css}`);
  crosshair.append(bar('left:-1px;top:-14px;width:2px;height:8px;'), bar('left:-1px;top:6px;width:2px;height:8px;'), bar('left:-14px;top:-1px;width:8px;height:2px;'), bar('left:6px;top:-1px;width:8px;height:2px;'));

  // Ammo panel.
  const ammo = styled(doc, 'div', 'position:absolute;right:16px;bottom:52px;text-align:right;font:700 36px/1 system-ui,sans-serif;');
  ammo.id = 'hud-ammo';
  const ammoCount = doc.createElement('div');
  const ammoStatus = styled(doc, 'div', 'font:600 14px/1.6 system-ui,sans-serif;min-height:22px;');
  const reloadBar = styled(doc, 'div', 'height:4px;width:140px;margin-left:auto;background:rgba(255,255,255,0.25);display:none;');
  const reloadFill = styled(doc, 'div', 'height:100%;width:0;background:#fff;');
  reloadBar.append(reloadFill);
  const keys = styled(doc, 'div', 'font:12px/1.4 system-ui,sans-serif;opacity:0.8;');
  keys.textContent = 'LMB fire  R reload  Shift sprint';
  ammo.append(ammoCount, ammoStatus, reloadBar, keys);

  const hint = styled(doc, 'div', 'position:absolute;bottom:24px;left:0;right:0;text-align:center;font:16px system-ui,sans-serif;');
  hint.id = 'hud-hint';
  const expedition = styled(doc, 'div', 'position:absolute;top:8px;right:8px;text-align:right;font:600 14px/1.5 system-ui,sans-serif;text-shadow:0 1px 2px #000;');
  expedition.id = 'hud-expedition';
  const expeditionInfo = styled(doc, 'div', 'white-space:pre-line;');
  const rejection = styled(doc, 'div', 'min-height:21px;color:#ffd27a;font:12px/1.5 system-ui,sans-serif;');
  expedition.append(expeditionInfo, rejection);
  const warnings = styled(doc, 'div', 'position:absolute;top:68px;right:8px;max-width:40vw;font:12px monospace;color:#ffd27a;text-align:right;');
  warnings.id = 'hud-warnings';
  const fatalBox = styled(doc, 'div', 'position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(20,0,0,0.85);font:18px system-ui,sans-serif;padding:24px;text-align:center;');
  fatalBox.id = 'hud-fatal';
  root.append(stats, crosshair, ammo, hint, expedition, warnings, fatalBox);
  let statsVisible = true;
  let expeditionData: ExpeditionHudData | undefined;

  const updateExpedition = (): void => {
    if (expeditionData === undefined) return;
    expeditionInfo.textContent = [
      expeditionData.title,
      `Expedition ${expeditionData.time}`,
      expeditionData.zoneName === null ? 'Beyond mapped zones' : expeditionData.zoneName,
    ].join('\n');
    rejection.textContent = expeditionData.rejection ?? '';
  };

  return {
    setExpedition(data: ExpeditionHudData): void {
      expeditionData = data;
      updateExpedition();
    },
    update({ state, weapon, reloadProgress, sprinting, reserveCapacity, infiniteReserve, fps, triangles }): void {
      ammoCount.textContent = `${weapon.magazine} / ${infiniteReserve ? '\u221e' : weapon.reserve}`;
      ammoCount.style.color = weapon.magazine === 0 ? '#ff6b6b' : '#fff';
      if (weapon.phase === 'reloading') {
        ammoStatus.textContent = 'RELOADING';
        reloadBar.style.display = 'block';
        reloadFill.style.width = `${Math.round(reloadProgress * 100)}%`;
      } else {
        reloadBar.style.display = 'none';
        if (weapon.magazine === 0 && weapon.reserve === 0 && !infiniteReserve) ammoStatus.textContent = 'NO AMMO';
        else if (weapon.magazine === 0) ammoStatus.textContent = 'EMPTY, PRESS R';
        else if (sprinting) ammoStatus.textContent = 'SPRINTING';
        else ammoStatus.textContent = '';
      }
      if (!statsVisible) return;
      const speed = Math.hypot(state.velocity.x, state.velocity.z);
      stats.textContent = [
        `pos      ${state.position.x.toFixed(2)}, ${state.position.y.toFixed(2)}, ${state.position.z.toFixed(2)}`,
        `speed    ${speed.toFixed(2)} m/s`,
        `grounded ${state.grounded}`,
        `tick     ${state.tick}`,
        `respawns ${state.respawns}`,
        `shots    ${weapon.shotsFired}`,
        infiniteReserve ? 'reserve  infinite' : `reserve  ${weapon.reserve} (start ${reserveCapacity})`,
        `fps      ${fps.toFixed(0)}`,
        `collision triangles ${triangles}`,
        ...(expeditionData === undefined ? [] : [
          `expedition tick ${expeditionData.tick}`,
          `State_Hash ${expeditionData.stateHash ?? 'pending (every 60 ticks)'}`,
          `events last tick ${expeditionData.eventCount}`,
          `event types ${expeditionData.eventTypes.join(', ') || '(none)'}`,
        ]),
        'F3 debug panel   F4 collision overlay   F6 zone overlay',
      ].join('\n');
    },
    toggle(): void {
      statsVisible = !statsVisible;
      stats.style.display = statsVisible ? 'block' : 'none';
    },
    setHint(text: string): void {
      hint.textContent = text;
    },
    addWarning(text: string): void {
      const line = doc.createElement('div');
      line.textContent = text;
      warnings.append(line);
    },
    fatal(text: string): void {
      fatalBox.textContent = text;
      fatalBox.style.display = 'flex';
    },
  };
}
