import { CanvasTexture, Sprite, SpriteMaterial } from 'three';

export interface Nameplate {
  readonly sprite: Sprite;
  /** Redraws the bar when the numbers changed. */
  set(health: number, maxHealth: number): void;
  dispose(): void;
}

const WIDTH = 128;
const HEIGHT = 16;

/** A health bar that floats over a character and always faces the camera. */
export function createNameplate(): Nameplate {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  const texture = new CanvasTexture(canvas);
  const material = new SpriteMaterial({ map: texture, transparent: true, toneMapped: false });
  const sprite = new Sprite(material);
  sprite.scale.set(0.9, 0.9 * (HEIGHT / WIDTH), 1);
  let shownHealth = Number.NaN;
  let shownMax = Number.NaN;

  return {
    sprite,
    set(health: number, maxHealth: number): void {
      if (ctx === null || (health === shownHealth && maxHealth === shownMax)) return;
      shownHealth = health;
      shownMax = maxHealth;
      const fraction = maxHealth > 0 ? Math.min(1, Math.max(0, health / maxHealth)) : 0;
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.fillStyle = fraction > 0.5 ? '#4cd964' : fraction > 0.25 ? '#ffcc00' : '#ff3b30';
      ctx.fillRect(2, 2, (WIDTH - 4) * fraction, HEIGHT - 4);
      texture.needsUpdate = true;
    },
    dispose(): void {
      texture.dispose();
      material.dispose();
    },
  };
}
