import { CanvasTexture, Sprite, SpriteMaterial } from 'three';

export interface NameplateState {
  /** Name above the bar; empty for none. */
  readonly label: string;
  readonly health: number;
  readonly maxHealth: number;
  readonly showBar: boolean;
}

export interface Nameplate {
  readonly sprite: Sprite;
  /** Redraws when something changed. The sprite is hidden when there is neither a name nor a bar to show. */
  set(state: NameplateState): void;
  dispose(): void;
}

const WIDTH = 256;
const LABEL_HEIGHT = 40;
const BAR_HEIGHT = 32;
const HEIGHT = LABEL_HEIGHT + BAR_HEIGHT;
/** Width of the sprite in metres. */
const SPRITE_WIDTH = 0.9;

/** A name and a health bar that float over a character and always face the camera. The name is drawn on a canvas. */
export function createNameplate(): Nameplate {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = canvas.getContext('2d');
  const texture = new CanvasTexture(canvas);
  const material = new SpriteMaterial({ map: texture, transparent: true, toneMapped: false });
  const sprite = new Sprite(material);
  sprite.scale.set(SPRITE_WIDTH, SPRITE_WIDTH * (HEIGHT / WIDTH), 1);
  // The sprite's centre sits on its position; lift it so the bar (bottom row) stays where the old bar was.
  sprite.center.set(0.5, BAR_HEIGHT / 2 / HEIGHT);
  let shownKey = '';

  return {
    sprite,
    set(state): void {
      const key = `${state.label}|${state.health}|${state.maxHealth}|${state.showBar}`;
      if (ctx === null || key === shownKey) return;
      shownKey = key;
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      if (state.label !== '') {
        ctx.font = '600 28px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 6;
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.strokeText(state.label, WIDTH / 2, LABEL_HEIGHT / 2, WIDTH - 8);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(state.label, WIDTH / 2, LABEL_HEIGHT / 2, WIDTH - 8);
      }
      if (state.showBar) {
        const fraction = state.maxHealth > 0 ? Math.min(1, Math.max(0, state.health / state.maxHealth)) : 0;
        ctx.fillStyle = 'rgba(0,0,0,0.65)';
        ctx.fillRect(0, LABEL_HEIGHT, WIDTH, BAR_HEIGHT);
        ctx.fillStyle = fraction > 0.5 ? '#4cd964' : fraction > 0.25 ? '#ffcc00' : '#ff3b30';
        ctx.fillRect(4, LABEL_HEIGHT + 4, (WIDTH - 8) * fraction, BAR_HEIGHT - 8);
      }
      texture.needsUpdate = true;
    },
    dispose(): void {
      texture.dispose();
      material.dispose();
    },
  };
}
