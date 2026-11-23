import type { PlayerState } from '@game2/contracts';
import type { WeaponState } from '@game2/sim';
import { DEBUG_OFF_CLASS, DEBUG_ONLY_CLASS, installHudStyles } from './hud-theme.js';

export interface HudData {
  readonly state: PlayerState;
  readonly weapon: WeaponState;
  /** Reload progress from 0 to 1 while reloading. */
  readonly reloadProgress: number;
  readonly sprinting: boolean;
  /** 0 at the hip, 1 aiming down the sights. The crosshair fades out as the sights come up. */
  readonly aimAmount: number;
  readonly reserveCapacity: number;
  readonly infiniteReserve: boolean;
  readonly fps: number;
  readonly triangles: number;
  /** Drawing cost of the last frame, shown in the debug panel. */
  readonly renderStats: string;
}

export interface Hud {
  update(data: HudData): void;
  /** Shows or hides the debug view (F3): the debug panel, the key hints, the hint line and every other element marked debug-only. Off at first. */
  toggle(): void;
  /** Persistent hint, for example "Click the game to look around". Empty text hides it. */
  setHint(text: string): void;
  /** Adds a non-fatal problem line (for example a failed model load). */
  addWarning(text: string): void;
  /** Stops the game visibly with a message. */
  fatal(text: string): void;
  /** Moves the debug panel down, so another panel can sit above it at the top left. */
  setStatsOffset(topPx: number): void;
  /** Extra lines at the end of the debug panel, for example the positions of other players. */
  setDebugLines(lines: readonly string[]): void;
  /** Replaces the line of key hints at the bottom left (debug view only). */
  setKeyHint(text: string): void;
  /** Flashes an X at the crosshair for a shot that hit a character (red for a head shot). */
  flashHit(head: boolean): void;
  /** Shows or hides the crosshair (the rifle's aiming mark). */
  setCrosshairVisible(visible: boolean): void;
  /** Shows or hides the ammunition counter, which only the forms that can fire use. */
  setAmmoVisible(visible: boolean): void;
  /** Shows a message in the middle of the screen for a few seconds. */
  showNotice(text: string, seconds: number): void;
}

function styled<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, css: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  element.style.cssText = css;
  return element;
}

export function createHud(doc: Document, root: HTMLElement): Hud {
  installHudStyles(doc);
  // The debug pieces stay hidden until F3.
  root.classList.add(DEBUG_OFF_CLASS);
  const stats = styled(doc, 'pre', 'position:absolute;top:8px;left:8px;margin:0;font:12px/1.4 monospace;background:rgba(0,0,0,0.45);padding:6px 8px;border-radius:4px;');
  stats.id = 'hud-stats';
  stats.classList.add(DEBUG_ONLY_CLASS);

  // Crosshair: four short bars around the centre.
  const crosshair = styled(doc, 'div', 'position:absolute;left:50%;top:50%;width:0;height:0;');
  crosshair.id = 'hud-crosshair';
  const bar = (css: string): HTMLDivElement => styled(doc, 'div', `position:absolute;background:#fff;box-shadow:0 0 2px #000;${css}`);
  crosshair.append(bar('left:-1px;top:-14px;width:2px;height:8px;'), bar('left:-1px;top:6px;width:2px;height:8px;'), bar('left:-14px;top:-1px;width:8px;height:2px;'), bar('left:6px;top:-1px;width:8px;height:2px;'));

  // Ammo plate, bottom right beside the Settings gear. The status line sits above it, the reload bar inside it.
  const ammo = doc.createElement('div');
  ammo.id = 'hud-ammo';
  const ammoCount = doc.createElement('div');
  ammoCount.className = 'hud-ammo-count';
  const ammoStatus = doc.createElement('div');
  ammoStatus.className = 'hud-ammo-status';
  const reloadBar = doc.createElement('div');
  reloadBar.className = 'hud-ammo-reload';
  reloadBar.style.display = 'none';
  const reloadFill = doc.createElement('div');
  reloadBar.append(reloadFill);
  ammo.append(ammoCount, ammoStatus, reloadBar);
  let ammoShown = true;

  const keys = doc.createElement('div');
  keys.id = 'hud-keys';
  keys.className = DEBUG_ONLY_CLASS;
  keys.textContent = 'LMB fire  RMB aim  R reload  Shift sprint';

  const hint = styled(doc, 'div', 'position:absolute;bottom:120px;left:0;right:0;text-align:center;font:16px system-ui,sans-serif;text-shadow:0 1px 3px #000;pointer-events:none;');
  hint.id = 'hud-hint';
  hint.className = DEBUG_ONLY_CLASS;
  // Under the mini map, which takes the top right corner.
  const warnings = styled(doc, 'div', 'position:absolute;top:270px;right:8px;max-width:40vw;font:12px monospace;color:#ffd27a;text-align:right;');
  warnings.id = 'hud-warnings';
  const fatalBox = styled(doc, 'div', 'position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(20,0,0,0.85);font:18px system-ui,sans-serif;padding:24px;text-align:center;');
  fatalBox.id = 'hud-fatal';
  const hitMarker = styled(doc, 'div', 'position:absolute;left:50%;top:50%;width:0;height:0;opacity:0;');
  hitMarker.id = 'hud-hit-marker';
  const hitBar = (rotation: number): HTMLDivElement =>
    styled(doc, 'div', `position:absolute;left:-9px;top:-1px;width:18px;height:2px;background:currentColor;box-shadow:0 0 2px #000;transform:rotate(${rotation}deg);`);
  hitMarker.append(hitBar(45), hitBar(-45));
  let hitTimer: number | undefined;
  const notice = styled(doc, 'div', 'position:absolute;left:0;right:0;top:62%;text-align:center;font:600 18px system-ui,sans-serif;text-shadow:0 1px 3px #000;opacity:0;transition:opacity 0.2s;');
  notice.id = 'hud-notice';
  let noticeTimer: number | undefined;
  root.append(stats, crosshair, hitMarker, ammo, keys, hint, notice, warnings, fatalBox);
  let statsVisible = false;
  let debugLines: readonly string[] = [];

  return {
    update({ state, weapon, reloadProgress, sprinting, aimAmount, reserveCapacity, infiniteReserve, fps, triangles, renderStats }): void {
      crosshair.style.opacity = String(Math.max(0, 1 - aimAmount * 2));
      ammoCount.textContent = `${weapon.magazine} / ${infiniteReserve ? '\u221e' : weapon.reserve}`;
      ammoCount.className = weapon.magazine === 0 ? 'hud-ammo-count hud-empty' : 'hud-ammo-count';
      if (weapon.phase === 'reloading') {
        ammoStatus.textContent = 'RELOADING';
        reloadBar.style.display = ammoShown ? 'block' : 'none';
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
        renderStats,
        'F3 debug panel   F4 collision overlay   F6 trees   F7 tree shadows   F9 test spots',
        ...debugLines,
      ].join('\n');
    },
    toggle(): void {
      statsVisible = !statsVisible;
      root.classList.toggle(DEBUG_OFF_CLASS, !statsVisible);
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
    setDebugLines(lines: readonly string[]): void {
      debugLines = lines;
    },
    setKeyHint(text: string): void {
      keys.textContent = text;
    },
    setCrosshairVisible(visible: boolean): void {
      crosshair.style.display = visible ? '' : 'none';
    },
    setAmmoVisible(visible: boolean): void {
      // The whole plate goes: only the forms that can fire have ammunition.
      ammoShown = visible;
      ammo.style.display = visible ? '' : 'none';
      if (!visible) reloadBar.style.display = 'none';
    },
    showNotice(text: string, seconds: number): void {
      const view = doc.defaultView;
      notice.textContent = text;
      notice.style.opacity = '1';
      if (view === null) return;
      if (noticeTimer !== undefined) view.clearTimeout(noticeTimer);
      noticeTimer = view.setTimeout(() => {
        notice.style.opacity = '0';
      }, seconds * 1000);
    },
    setStatsOffset(topPx: number): void {
      stats.style.top = String(topPx) + "px";
    },
    flashHit(head: boolean): void {
      const view = doc.defaultView;
      if (view === null) return;
      if (hitTimer !== undefined) view.clearTimeout(hitTimer);
      hitMarker.style.transition = 'none';
      hitMarker.style.color = head ? '#ff4040' : '#ffffff';
      hitMarker.style.opacity = '1';
      hitTimer = view.setTimeout(() => {
        hitMarker.style.transition = 'opacity 0.25s';
        hitMarker.style.opacity = '0';
      }, 70);
    },
  };
}
