export interface PlayerPanel {
  /** Shows the weapon. `iconUrl` is an image; without it the name is shown as text. */
  setWeapon(name: string, iconUrl: string | undefined): void;
  /** `poisoned`: a venomous bite is taking health every second; the bar turns venom green and says so. */
  setHealth(health: number, maxHealth: number, poisoned?: boolean): void;
  /** Distance from the top of the screen to the bottom of the panel, so other HUD pieces can sit below it. */
  readonly bottomPx: number;
  dispose(): void;
}

const TOP_PX = 8;
const HEIGHT_PX = 84;

/** Top left of the screen: the weapon the player holds and the player's own health. */
export function createPlayerPanel(doc: Document, root: HTMLElement): PlayerPanel {
  const panel = doc.createElement('div');
  panel.id = 'hud-player';
  panel.style.cssText = `position:absolute;top:${TOP_PX}px;left:8px;height:${HEIGHT_PX}px;box-sizing:border-box;display:flex;align-items:center;gap:12px;padding:6px 10px;background:rgba(0,0,0,0.45);border-radius:4px;font:600 12px system-ui,sans-serif;`;

  const weapon = doc.createElement('div');
  weapon.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;width:150px;gap:2px;';
  const image = doc.createElement('img');
  image.id = 'hud-weapon-icon';
  image.alt = '';
  image.style.cssText = 'display:none;width:150px;height:auto;max-height:52px;object-fit:contain;';
  const weaponName = doc.createElement('div');
  weaponName.id = 'hud-weapon-name';
  weaponName.style.cssText = 'opacity:0.85;letter-spacing:0.5px;';
  weapon.append(image, weaponName);

  const health = doc.createElement('div');
  health.style.cssText = 'display:flex;flex-direction:column;gap:4px;min-width:140px;';
  const healthNumber = doc.createElement('div');
  healthNumber.id = 'hud-health';
  healthNumber.style.cssText = 'font:700 30px/1 system-ui,sans-serif;';
  const bar = doc.createElement('div');
  bar.style.cssText = 'height:8px;background:rgba(255,255,255,0.25);';
  const fill = doc.createElement('div');
  fill.id = 'hud-health-fill';
  fill.style.cssText = 'height:100%;width:100%;background:#4cd964;transition:width 0.15s;';
  bar.append(fill);
  const venom = doc.createElement('div');
  venom.id = 'hud-venom';
  venom.textContent = 'POISONED: find a health kit';
  venom.style.cssText = 'display:none;color:#9dff57;font:700 11px system-ui,sans-serif;letter-spacing:0.4px;text-shadow:0 1px 2px #000;';
  health.append(healthNumber, bar, venom);

  panel.append(weapon, health);
  root.append(panel);

  return {
    setWeapon(name, iconUrl) {
      weaponName.textContent = name;
      if (iconUrl === undefined) {
        image.style.display = 'none';
        return;
      }
      image.src = iconUrl;
      image.style.display = 'block';
    },
    setHealth(value, maxHealth, poisoned = false) {
      const fraction = maxHealth > 0 ? Math.max(0, Math.min(1, value / maxHealth)) : 0;
      healthNumber.textContent = String(Math.max(0, Math.ceil(value)));
      healthNumber.style.color = poisoned ? '#9dff57' : fraction > 0.5 ? '#ffffff' : fraction > 0.25 ? '#ffcc00' : '#ff453a';
      fill.style.width = `${fraction * 100}%`;
      fill.style.background = poisoned ? '#7dd321' : fraction > 0.5 ? '#4cd964' : fraction > 0.25 ? '#ffcc00' : '#ff3b30';
      venom.style.display = poisoned ? 'block' : 'none';
    },
    bottomPx: TOP_PX + HEIGHT_PX,
    dispose() {
      panel.remove();
    },
  };
}
