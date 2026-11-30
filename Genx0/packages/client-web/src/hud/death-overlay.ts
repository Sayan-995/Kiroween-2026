export interface DeathOverlay {
  /** Shows the overlay. `killer` is a player id, or null when unknown. */
  show(killer: string | null): void;
  /** Seconds left until the respawn. */
  setCountdown(seconds: number): void;
  hide(): void;
  dispose(): void;
}

/** Full-screen red tint with "eliminated by" and the respawn countdown. All text is set as text, never as HTML. */
export function createDeathOverlay(doc: Document, root: HTMLElement): DeathOverlay {
  const overlay = doc.createElement('div');
  overlay.id = 'hud-death';
  overlay.style.cssText = 'position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:rgba(110,0,0,0.38);font-family:system-ui,sans-serif;text-align:center;';
  const title = doc.createElement('div');
  title.style.cssText = 'font:700 34px system-ui,sans-serif;letter-spacing:1px;';
  const killerLine = doc.createElement('div');
  killerLine.id = 'hud-death-killer';
  killerLine.style.cssText = 'font:600 18px system-ui,sans-serif;opacity:0.9;';
  const countdown = doc.createElement('div');
  countdown.id = 'hud-death-countdown';
  countdown.style.cssText = 'font:600 18px system-ui,sans-serif;';
  title.textContent = 'ELIMINATED';
  overlay.append(title, killerLine, countdown);
  root.append(overlay);
  return {
    show(killer) {
      killerLine.textContent = killer === null ? '' : `by ${killer}`;
      overlay.style.display = 'flex';
    },
    setCountdown(seconds) {
      countdown.textContent = seconds > 0 ? `Respawning in ${Math.ceil(seconds)}` : 'Respawning...';
    },
    hide() {
      overlay.style.display = 'none';
    },
    dispose() {
      overlay.remove();
    },
  };
}
