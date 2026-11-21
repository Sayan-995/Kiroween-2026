import type { FormId } from '@game2/contracts';
import type { AnimalOption } from '../forms/animal-choice.js';
import type { WheelPoint } from '../forms/wheel-select.js';

/** Distance in pixels from the middle to the far edge of the ring; the mouse is kept inside this. */
export const WHEEL_RADIUS_PX = 190;
/** Radius of the hollow, always-transparent inner circle. */
const INNER_RADIUS_PX = 74;
const SVG_NS = 'http://www.w3.org/2000/svg';
/** The pale omnitrix green of the wheel. */
const GREEN = '#9fe8b8';
const GREEN_BRIGHT = '#caffdd';

export interface AnimalWheelView {
  /** Loads the given icon URLs into the browser now, so the wheel does not stall the first time it opens. */
  preload(urls: readonly string[]): void;
  /** Shows the wheel with these animals, `selected` lit. */
  show(options: readonly AnimalOption[], selected: FormId): void;
  /** Lights one animal's wedge. */
  select(id: FormId): void;
  /** Moves the dot that stands for the mouse; `point` is the distance from the middle in pixels. */
  moveCursor(point: WheelPoint): void;
  hide(): void;
  dispose(): void;
}

/** A point on a circle of `radius` at `angle` (0 points up, grows clockwise), in the SVG's own coordinates. */
function onCircle(cx: number, cy: number, radius: number, angle: number): { x: number; y: number } {
  return { x: cx + Math.sin(angle) * radius, y: cy - Math.cos(angle) * radius };
}

/**
 * The path of one ring-band wedge (a donut slice): the outer arc from `start` to `end`, a line in to the inner circle,
 * the inner arc back, and a line out. Only this band is filled; the hollow middle inside the inner circle is never drawn.
 */
function bandWedgePath(cx: number, cy: number, inner: number, outer: number, start: number, end: number): string {
  const large = end - start > Math.PI ? 1 : 0;
  const o1 = onCircle(cx, cy, outer, start);
  const o2 = onCircle(cx, cy, outer, end);
  const i2 = onCircle(cx, cy, inner, end);
  const i1 = onCircle(cx, cy, inner, start);
  // SVG sweep flag 1 goes clockwise for the outer arc; 0 comes back the other way for the inner arc.
  return [
    `M ${o1.x.toFixed(2)} ${o1.y.toFixed(2)}`,
    `A ${outer} ${outer} 0 ${large} 1 ${o2.x.toFixed(2)} ${o2.y.toFixed(2)}`,
    `L ${i2.x.toFixed(2)} ${i2.y.toFixed(2)}`,
    `A ${inner} ${inner} 0 ${large} 0 ${i1.x.toFixed(2)} ${i1.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

/** The ring of animals that opens while T is held: a donut split into equal wedges, the band of the picked one lit green. */
export function createAnimalWheelView(doc: Document, parent: HTMLElement): AnimalWheelView {
  const size = WHEEL_RADIUS_PX * 2 + 24;
  const cx = size / 2;
  const cy = size / 2;

  const root = doc.createElement('div');
  root.id = 'hud-animal-wheel';
  root.style.cssText =
    'position:absolute;inset:0;z-index:15;display:none;align-items:center;justify-content:center;pointer-events:none;background:radial-gradient(circle at 50% 50%,rgba(8,26,16,0.45),rgba(8,26,16,0.12) 55%,rgba(8,26,16,0) 75%);';

  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.style.cssText = 'overflow:visible;';

  const defs = doc.createElementNS(SVG_NS, 'defs');
  const glow = doc.createElementNS(SVG_NS, 'filter');
  glow.setAttribute('id', 'wheel-glow');
  glow.setAttribute('x', '-50%');
  glow.setAttribute('y', '-50%');
  glow.setAttribute('width', '200%');
  glow.setAttribute('height', '200%');
  const blur = doc.createElementNS(SVG_NS, 'feGaussianBlur');
  blur.setAttribute('stdDeviation', '4');
  blur.setAttribute('result', 'b');
  const merge = doc.createElementNS(SVG_NS, 'feMerge');
  const m1 = doc.createElementNS(SVG_NS, 'feMergeNode');
  m1.setAttribute('in', 'b');
  const m2 = doc.createElementNS(SVG_NS, 'feMergeNode');
  m2.setAttribute('in', 'SourceGraphic');
  merge.append(m1, m2);
  glow.append(blur, merge);
  defs.append(glow);
  svg.append(defs);

  // The two outlines: outer rim and the transparent inner circle. Neither is ever filled.
  const outer = doc.createElementNS(SVG_NS, 'circle');
  outer.setAttribute('cx', String(cx));
  outer.setAttribute('cy', String(cy));
  outer.setAttribute('r', String(WHEEL_RADIUS_PX));
  outer.setAttribute('fill', 'none');
  outer.setAttribute('stroke', 'rgba(150,230,175,0.4)');
  outer.setAttribute('stroke-width', '2');
  const inner = doc.createElementNS(SVG_NS, 'circle');
  inner.setAttribute('cx', String(cx));
  inner.setAttribute('cy', String(cy));
  inner.setAttribute('r', String(INNER_RADIUS_PX));
  inner.setAttribute('fill', 'none');
  inner.setAttribute('stroke', 'rgba(150,230,175,0.45)');
  inner.setAttribute('stroke-width', '2');

  const wedgeLayer = doc.createElementNS(SVG_NS, 'g');
  const iconLayer = doc.createElementNS(SVG_NS, 'g');

  svg.append(wedgeLayer, iconLayer, outer, inner);
  root.append(svg);
  parent.append(root);

  interface Wedge {
    readonly path: SVGPathElement;
    readonly label: string;
  }
  let wedges = new Map<FormId, Wedge>();

  // Icons kept decoded and in the DOM (off screen) from the first preload, so the first open does not fetch or decode them.
  const warmed = new Map<string, SVGImageElement>();
  const warmLayer = doc.createElementNS(SVG_NS, 'g');
  warmLayer.setAttribute('opacity', '0');
  warmLayer.style.pointerEvents = 'none';
  svg.append(warmLayer);

  const light = (selected: FormId): void => {
    for (const [id, wedge] of wedges) {
      const on = id === selected;
      wedge.path.setAttribute('fill', on ? 'rgba(70,205,125,0.30)' : 'rgba(60,130,80,0.08)');
      wedge.path.setAttribute('stroke', on ? GREEN_BRIGHT : 'rgba(150,210,170,0.3)');
      wedge.path.setAttribute('stroke-width', on ? '2.5' : '1.5');
      if (on) wedge.path.setAttribute('filter', 'url(#wheel-glow)');
      else wedge.path.removeAttribute('filter');
    }
  };

  return {
    preload(urls) {
      for (const url of urls) {
        if (warmed.has(url)) continue;
        const image = doc.createElementNS(SVG_NS, 'image');
        image.setAttribute('href', url);
        image.setAttribute('width', '1');
        image.setAttribute('height', '1');
        warmLayer.append(image);
        warmed.set(url, image);
      }
    },
    show(options, selected) {
      wedgeLayer.replaceChildren();
      iconLayer.replaceChildren();
      wedges = new Map();
      const count = Math.max(1, options.length);
      const step = (Math.PI * 2) / count;
      const midRadius = (INNER_RADIUS_PX + WHEEL_RADIUS_PX) / 2;
      const iconSize = Math.min(72, step * midRadius * 0.7);
      options.forEach((option, index) => {
        const centreAngle = index * step;
        const start = centreAngle - step / 2;
        const end = centreAngle + step / 2;
        const path = doc.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', bandWedgePath(cx, cy, INNER_RADIUS_PX, WHEEL_RADIUS_PX, start, end));
        wedgeLayer.append(path);
        wedges.set(option.id, { path, label: option.label });

        const at = onCircle(cx, cy, midRadius, centreAngle);
        if (option.icon !== undefined) {
          const image = doc.createElementNS(SVG_NS, 'image');
          image.setAttribute('href', option.icon);
          image.setAttribute('x', (at.x - iconSize / 2).toFixed(1));
          image.setAttribute('y', (at.y - iconSize / 2).toFixed(1));
          image.setAttribute('width', String(iconSize));
          image.setAttribute('height', String(iconSize));
          iconLayer.append(image);
        } else {
          // Fallback for a form with no icon yet: its first letter, in the wheel green.
          const text = doc.createElementNS(SVG_NS, 'text');
          text.setAttribute('x', at.x.toFixed(1));
          text.setAttribute('y', (at.y + 10).toFixed(1));
          text.setAttribute('text-anchor', 'middle');
          text.setAttribute('fill', GREEN);
          text.setAttribute('font', '700 28px system-ui, sans-serif');
          text.textContent = option.label.charAt(0).toUpperCase();
          iconLayer.append(text);
        }
      });
      light(selected);
      root.style.display = 'flex';
    },
    select(id) {
      light(id);
    },
    // The pointer itself is not drawn; the mouse direction still lights the wedge it points at (see select).
    moveCursor() {},
    hide() {
      root.style.display = 'none';
    },
    dispose() {
      root.remove();
    },
  };
}
