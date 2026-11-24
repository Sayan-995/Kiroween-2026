import { formMeter } from './form-timer.js';
import type { FormTimerState } from './form-timer.js';
import { installHudStyles } from './hud-theme.js';

/** An animal form as the badge shows it. */
export interface BadgeAnimal {
  readonly name: string;
  /** The animal's icon, or undefined to show its name instead. */
  readonly iconUrl: string | undefined;
}

export interface PlayerPanel {
  /** The weapon in the badge. `iconUrl` is an image; without it the name is shown as text. */
  setWeapon(name: string, iconUrl: string | undefined): void;
  /** `poisoned`: a venomous bite is taking health every second, and the bar turns venom green. */
  setHealth(health: number, maxHealth: number, poisoned?: boolean): void;
  /** The animal the player is now, shown in the badge instead of the weapon. Undefined: the soldier, with the weapon. */
  showAnimal(animal: BadgeAnimal | undefined): void;
  /** The blue bar: empties during an animal form and fills again during the cooldown. Cheap to call every frame. */
  setFormMeter(state: FormTimerState): void;
  /** Jiggles the blue bar for a moment: T was pressed before the bar was full again. */
  shakeFormMeter(): void;
  /**
   * The ring inside the badge as the attack meter: ill from 0 (just used) to 1 (ready). Undefined: the form has no
   * attack, and the ring is a plain thin line. Cheap to call every frame.
   */
  setAttackMeter(fill: number | undefined): void;
  /** Distance from the top of the screen to the bottom of the panel, so other HUD pieces can sit below it. */
  readonly bottomPx: number;
  dispose(): void;
}

const TOP_PX = 10;
const HEIGHT_PX = 112;

function part<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  element.className = className;
  return element;
}

/** A bar track that sits in one of the frame slots of the panel art. */
function bar(doc: Document, kind: string): { readonly root: HTMLDivElement; readonly fill: HTMLDivElement } {
  const root = part(doc, 'div', `hud-track ${kind}`);
  const fill = part(doc, 'div', 'hud-fill');
  root.append(fill);
  return { root, fill };
}

/** Top left: a round badge with the weapon (or the animal), and the health bar and the blue animal-form bar coming out of it. */
export function createPlayerPanel(doc: Document, root: HTMLElement): PlayerPanel {
  // The stylesheet is shared with the rest of the HUD, so it stays when the panel goes.
  installHudStyles(doc);
  const panel = part(doc, 'div', '');
  panel.id = 'hud-player';

  const badge = part(doc, 'div', 'hud-badge');
  const image = part(doc, 'img', '');
  image.id = 'hud-weapon-icon';
  image.alt = '';
  const badgeName = part(doc, 'div', 'hud-badge-name');
  badgeName.id = 'hud-weapon-name';
  badge.append(image, badgeName);

  const health = bar(doc, 'hud-track-health');
  health.root.id = 'hud-health';
  health.fill.id = 'hud-health-fill';
  const form = bar(doc, 'hud-track-form');
  form.root.id = 'hud-form-bar';
  form.fill.id = 'hud-form-fill';

  const ring = part(doc, 'div', 'hud-attack-ring');
  ring.id = 'hud-attack';
  panel.append(health.root, form.root, ring, badge);
  root.append(panel);

  let weapon: BadgeAnimal = { name: '', iconUrl: undefined };
  let animal: BadgeAnimal | undefined;
  let meterKey = '';
  let attackKey = '';
  let shake: Animation | undefined;

  const drawBadge = (): void => {
    const shown = animal ?? weapon;
    badgeName.textContent = shown.iconUrl === undefined ? shown.name : '';
    badgeName.style.display = shown.iconUrl === undefined ? '' : 'none';
    image.className = animal === undefined ? '' : 'hud-badge-animal';
    image.alt = shown.name;
    if (shown.iconUrl === undefined) {
      image.style.display = 'none';
      image.removeAttribute('src');
    } else {
      if (image.getAttribute('src') !== shown.iconUrl) image.src = shown.iconUrl;
      image.style.display = '';
    }
  };
  drawBadge();

  return {
    setWeapon(name, iconUrl) {
      weapon = { name, iconUrl };
      drawBadge();
    },
    setHealth(value, maxHealth, poisoned = false) {
      const fraction = maxHealth > 0 ? Math.max(0, Math.min(1, value / maxHealth)) : 0;
      health.fill.style.width = `${fraction * 100}%`;
      health.fill.className = `hud-fill${poisoned ? ' hud-poisoned' : fraction > 0.5 ? '' : fraction > 0.25 ? ' hud-low' : ' hud-critical'}`;
    },
    showAnimal(next) {
      if (next?.name === animal?.name && next?.iconUrl === animal?.iconUrl) return;
      animal = next;
      drawBadge();
    },
    setFormMeter(state) {
      const meter = formMeter(state);
      const percent = (meter.fill * 100).toFixed(1);
      const key = `${meter.look}:${percent}`;
      // Called every frame: only touch the page when the bar changed.
      if (key === meterKey) return;
      meterKey = key;
      form.fill.style.width = `${percent}%`;
      form.fill.className = `hud-fill${meter.look === 'refilling' ? ' hud-refilling' : ''}`;
      form.root.className = `hud-track hud-track-form${meter.look === 'ready' ? ' hud-form-ready' : meter.look === 'off' ? ' hud-form-off' : ''}`;
    },
    shakeFormMeter() {
      // A short side-to-side shake; a new press restarts it. Pages without the animation API just skip it.
      if (typeof form.root.animate !== 'function') return;
      shake?.cancel();
      shake = form.root.animate(
        [
          { transform: 'translateX(0)' },
          { transform: 'translateX(-4px)' },
          { transform: 'translateX(4px)' },
          { transform: 'translateX(-3px)' },
          { transform: 'translateX(3px)' },
          { transform: 'translateX(-1px)' },
          { transform: 'translateX(0)' },
        ],
        { duration: 320, easing: 'ease-out' },
      );
    },
    setAttackMeter(fill) {
      const share = fill === undefined || !Number.isFinite(fill) ? undefined : Math.max(0, Math.min(1, fill));
      const key = share === undefined ? 'none' : share.toFixed(3);
      // Called every frame: only touch the page when the ring changed.
      if (key === attackKey) return;
      attackKey = key;
      // The stylesheet hides the ring, so showing it needs an explicit value, not an empty one.
      ring.style.display = share === undefined ? 'none' : 'block';
      if (share === undefined) return;
      ring.style.setProperty('--hud-attack', `${(share * 100).toFixed(1)}%`);
      ring.className = `hud-attack-ring${share >= 1 ? ' hud-attack-ready' : ''}`;
    },
    bottomPx: TOP_PX + HEIGHT_PX,
    dispose() {
      panel.remove();
    },
  };
}