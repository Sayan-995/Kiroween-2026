import type { FormId } from '@game2/contracts';
import type { AnimalOption } from '../forms/animal-choice.js';
import { wheelSegmentCentre } from '../forms/wheel-select.js';
import type { WheelPoint } from '../forms/wheel-select.js';

/** Distance in pixels from the middle of the wheel to the middle of an animal. */
export const WHEEL_RADIUS_PX = 120;
const ITEM_SIZE_PX = 104;

export interface AnimalWheelView {
  /** Shows the wheel with these animals, `selected` lit. */
  show(options: readonly AnimalOption[], selected: FormId): void;
  /** Lights one animal. */
  select(id: FormId): void;
  /** Moves the dot that stands for the mouse; `point` is the distance from the middle in pixels. */
  moveCursor(point: WheelPoint): void;
  hide(): void;
  dispose(): void;
}

const ROOT_CSS =
  'position:absolute;inset:0;z-index:15;display:none;align-items:center;justify-content:center;pointer-events:none;background:radial-gradient(circle at 50% 50%,rgba(0,0,0,0.55),rgba(0,0,0,0.15) 60%,rgba(0,0,0,0) 80%);font:600 15px system-ui,sans-serif;color:#fff;text-shadow:0 1px 3px #000;';
const ITEM_BASE_CSS = `position:absolute;left:50%;top:50%;width:${ITEM_SIZE_PX}px;height:${ITEM_SIZE_PX}px;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;text-align:center;box-sizing:border-box;transition:background 0.08s,border-color 0.08s,transform 0.08s;`;

/** The ring of animals that opens while T is held. Text only; the player points with the mouse and lets go of T to choose. */
export function createAnimalWheelView(doc: Document, parent: HTMLElement): AnimalWheelView {
  const root = doc.createElement('div');
  root.id = 'hud-animal-wheel';
  root.style.cssText = ROOT_CSS;

  const stage = doc.createElement('div');
  stage.style.cssText = `position:relative;width:${WHEEL_RADIUS_PX * 2 + ITEM_SIZE_PX}px;height:${WHEEL_RADIUS_PX * 2 + ITEM_SIZE_PX}px;`;

  const ring = doc.createElement('div');
  ring.style.cssText = `position:absolute;left:50%;top:50%;width:${WHEEL_RADIUS_PX * 2}px;height:${WHEEL_RADIUS_PX * 2}px;transform:translate(-50%,-50%);border-radius:50%;border:2px solid rgba(255,255,255,0.18);box-sizing:border-box;`;

  const centre = doc.createElement('div');
  centre.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);text-align:center;width:150px;';
  const centreTitle = doc.createElement('div');
  centreTitle.style.cssText = 'font:600 12px system-ui,sans-serif;letter-spacing:2px;text-transform:uppercase;color:#cfd8df;';
  centreTitle.textContent = 'Transform into';
  const centreName = doc.createElement('div');
  centreName.style.cssText = 'font:700 22px system-ui,sans-serif;margin-top:2px;';
  centre.append(centreTitle, centreName);

  const cursor = doc.createElement('div');
  cursor.style.cssText = 'position:absolute;left:50%;top:50%;width:10px;height:10px;margin:-5px 0 0 -5px;border-radius:50%;background:#ffd66b;box-shadow:0 0 6px #000;';

  const hint = doc.createElement('div');
  hint.style.cssText = 'position:absolute;left:0;right:0;bottom:-34px;text-align:center;font:500 13px system-ui,sans-serif;color:#cfd8df;';
  hint.textContent = 'Move the mouse, let go of T to change';

  stage.append(ring, centre, cursor, hint);
  root.append(stage);
  parent.append(root);

  let items = new Map<FormId, { readonly element: HTMLElement; readonly label: string }>();

  const light = (selected: FormId): void => {
    for (const [id, item] of items) {
      const on = id === selected;
      item.element.style.background = on ? 'rgba(122,92,30,0.95)' : 'rgba(20,30,40,0.8)';
      item.element.style.border = on ? '3px solid #ffd66b' : '2px solid rgba(255,255,255,0.25)';
      item.element.style.transform = `${item.element.dataset['place'] ?? ''} scale(${on ? 1.12 : 1})`;
      if (on) centreName.textContent = item.label;
    }
  };

  return {
    show(options, selected) {
      for (const item of items.values()) item.element.remove();
      items = new Map();
      options.forEach((option, index) => {
        const element = doc.createElement('div');
        element.style.cssText = ITEM_BASE_CSS;
        const at = wheelSegmentCentre(index, options.length, WHEEL_RADIUS_PX);
        // A single animal sits at the top like the first of many.
        element.dataset['place'] = `translate(calc(-50% + ${at.x.toFixed(1)}px),calc(-50% + ${at.y.toFixed(1)}px))`;
        const name = doc.createElement('div');
        name.textContent = option.label;
        name.style.cssText = 'font:700 17px system-ui,sans-serif;';
        const detail = doc.createElement('div');
        detail.textContent = option.detail;
        detail.style.cssText = 'font:400 11px system-ui,sans-serif;color:#cfd8df;padding:0 8px;';
        element.append(name, detail);
        stage.append(element);
        items.set(option.id, { element, label: option.label });
      });
      light(selected);
      cursor.style.transform = 'translate(0px,0px)';
      root.style.display = 'flex';
    },
    select(id) {
      light(id);
    },
    moveCursor(point) {
      cursor.style.transform = `translate(${point.x.toFixed(1)}px,${point.y.toFixed(1)}px)`;
    },
    hide() {
      root.style.display = 'none';
    },
    dispose() {
      root.remove();
    },
  };
}
