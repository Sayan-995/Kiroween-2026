import { HUD_PALE } from './hud-theme.js';

export interface Compass {
  /** `yaw` is the camera turn in radians, as used by the camera rig. Zero looks toward the map's north, which is the -Z direction. */
  update(yaw: number): void;
  dispose(): void;
}

/** The painted strip (forest, mountain and a gold line with diamonds), served from `public/brand`. */
export const COMPASS_ART_URL = '/brand/hud-compass.png';
/** Size of the picture in pixels, the height of its gold line, and the middle of the diamond under the mountain, which marks the heading. */
const ART = { width: 1510, height: 142, lineY: 121, markX: 806 } as const;
const SCALE = 0.24;
/** Half the width of the sliding scale, kept inside the gold line. */
const HALF_SCALE_PX = 160;
const SCALE_HEIGHT_PX = 20;
const PIXELS_PER_DEGREE = 1.1;
const LETTERS: Readonly<Record<number, string>> = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };

function styled<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, css: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  element.style.cssText = css;
  return element;
}

/**
 * Top centre: the painted forest strip, with a scale under its gold line that slides as the player turns. The diamond
 * under the mountain marks the heading; the scale has letters for the four main directions and ticks every 15 degrees.
 */
export function createCompass(doc: Document, root: HTMLElement, topPx: number): Compass {
  const artWidth = ART.width * SCALE;
  const artHeight = ART.height * SCALE;
  const markX = ART.markX * SCALE;
  const lineY = ART.lineY * SCALE;
  const frame = styled(
    doc,
    'div',
    `position:absolute;top:${topPx}px;left:50%;width:${artWidth.toFixed(1)}px;height:${(lineY + SCALE_HEIGHT_PX).toFixed(1)}px;margin-left:${(-markX).toFixed(1)}px;pointer-events:none;`,
  );
  frame.id = 'hud-compass';
  const art = styled(doc, 'img', `position:absolute;left:0;top:0;width:${artWidth.toFixed(1)}px;height:${artHeight.toFixed(1)}px;filter:${HUD_PALE} drop-shadow(0 2px 3px rgba(0,0,0,0.45));`);
  art.src = COMPASS_ART_URL;
  art.alt = '';
  art.draggable = false;

  const fade = 'linear-gradient(90deg,transparent,#000 18%,#000 82%,transparent)';
  const scale = styled(
    doc,
    'div',
    `position:absolute;left:${(markX - HALF_SCALE_PX).toFixed(1)}px;top:${(lineY + 2).toFixed(1)}px;width:${HALF_SCALE_PX * 2}px;height:${SCALE_HEIGHT_PX}px;overflow:hidden;` +
      `-webkit-mask-image:${fade};mask-image:${fade};font:700 12px/1 Georgia,"Times New Roman",serif;color:#ddd3b8;text-shadow:0 1px 2px #000,0 0 4px rgba(0,0,0,0.7);`,
  );
  // The scale covers three full turns, so there is always something to show on both sides of the heading.
  const strip = styled(doc, 'div', `position:absolute;top:0;left:0;height:${SCALE_HEIGHT_PX}px;width:${360 * 3 * PIXELS_PER_DEGREE}px;will-change:transform;`);
  for (let degrees = -360; degrees < 720; degrees += 15) {
    const normal = ((degrees % 360) + 360) % 360;
    const letter = LETTERS[normal];
    const left = (degrees + 360) * PIXELS_PER_DEGREE;
    if (letter !== undefined) {
      const label = styled(doc, 'div', `position:absolute;left:${left - 15}px;top:4px;width:30px;text-align:center;${letter === 'N' ? 'color:#e0c98f;' : ''}`);
      label.textContent = letter;
      strip.append(label);
      continue;
    }
    const major = normal % 45 === 0;
    strip.append(styled(doc, 'div', `position:absolute;left:${left}px;top:1px;width:${major ? 2 : 1}px;height:${major ? 6 : 4}px;background:rgba(241,230,200,${major ? 0.9 : 0.6});box-shadow:0 0 1px #000;`));
  }
  scale.append(strip);
  frame.append(art, scale);
  root.append(frame);

  return {
    update(yaw): void {
      const bearing = ((((-yaw * 180) / Math.PI) % 360) + 360) % 360;
      const offset = HALF_SCALE_PX - (bearing + 360) * PIXELS_PER_DEGREE;
      strip.style.transform = `translateX(${offset.toFixed(1)}px)`;
    },
    dispose(): void {
      frame.remove();
    },
  };
}