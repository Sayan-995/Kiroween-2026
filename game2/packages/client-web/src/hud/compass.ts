export interface Compass {
  /** `yaw` is the camera turn in radians, as used by the camera rig. Zero looks toward the map's north, which is the -Z direction. */
  update(yaw: number): void;
  dispose(): void;
}

const PIXELS_PER_DEGREE = 3;
const WIDTH_PX = 360;
const NAMES: readonly string[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

/** The letters for a heading that is a multiple of 45 degrees, or undefined for the other ticks. */
function markName(degrees: number): string | undefined {
  return degrees % 45 === 0 ? NAMES[degrees / 45] : undefined;
}

function styled<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, css: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  element.style.cssText = css;
  return element;
}

/** A strip at the top of the screen that slides as the player turns, with letters for the main directions and ticks every 15 degrees. */
export function createCompass(doc: Document, root: HTMLElement, topPx: number): Compass {
  const frame = styled(
    doc,
    'div',
    `position:absolute;top:${topPx}px;left:50%;width:${WIDTH_PX}px;height:30px;margin-left:${-WIDTH_PX / 2}px;overflow:hidden;pointer-events:none;` +
      'font:600 12px/1 system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px #000;' +
      '-webkit-mask-image:linear-gradient(90deg,transparent,#000 22%,#000 78%,transparent);mask-image:linear-gradient(90deg,transparent,#000 22%,#000 78%,transparent);',
  );
  frame.id = 'hud-compass';
  // The strip covers three full turns, so there is always something to show on both sides of the heading.
  const strip = styled(doc, 'div', `position:absolute;top:0;left:0;height:30px;width:${360 * 3 * PIXELS_PER_DEGREE}px;will-change:transform;`);
  for (let degrees = -360; degrees < 720; degrees += 15) {
    const normal = ((degrees % 360) + 360) % 360;
    const name = markName(normal);
    const left = (degrees + 360) * PIXELS_PER_DEGREE;
    const tick = styled(
      doc,
      'div',
      `position:absolute;left:${left}px;top:${name === undefined ? 18 : 17}px;width:${name === undefined ? 1 : 2}px;height:${name === undefined ? 6 : 9}px;background:rgba(255,255,255,${name === undefined ? 0.55 : 0.95});`,
    );
    strip.append(tick);
    if (name !== undefined) {
      const label = styled(doc, 'div', `position:absolute;left:${left - 20}px;top:2px;width:40px;text-align:center;${name === 'N' ? 'color:#ff6b5e;' : ''}${name.length > 1 ? 'font-size:10px;opacity:0.85;' : 'font-size:13px;'}`);
      label.textContent = name;
      strip.append(label);
    }
  }
  const pointer = styled(
    doc,
    'div',
    `position:absolute;top:0;left:${WIDTH_PX / 2 - 5}px;width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:7px solid #ffd54a;`,
  );
  frame.append(strip, pointer);
  root.append(frame);

  return {
    update(yaw): void {
      const bearing = ((((-yaw * 180) / Math.PI) % 360) + 360) % 360;
      const offset = WIDTH_PX / 2 - (bearing + 360) * PIXELS_PER_DEGREE;
      strip.style.transform = `translateX(${offset.toFixed(1)}px)`;
    },
    dispose(): void {
      frame.remove();
    },
  };
}
