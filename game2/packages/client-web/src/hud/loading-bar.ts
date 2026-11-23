import { installEntranceStyles } from '../start/entrance-theme.js';

/**
 * A bar that shows how far the island has loaded: a gold fill with a bright head in a gold frame, the stage name in a tab
 * on the left and a counter that counts up on the right. Done adds a check mark, failed turns it coral with the reason.
 *
 * The `bottom` layout is centred in the lower part of the page (the loading screen). The `inline` layout sits in the
 * flow of its parent (the lobby). The fill moves with `transform` only. Text is always set as text, never HTML.
 */
export interface LoadingBar {
  readonly element: HTMLElement;
  /** How far loading has got, from 0 to 1, and the stage it is in. The bar only moves forward. */
  setProgress(progress: number, stage?: string): void;
  /** Loading is done: full bar, green, and a check mark. */
  setDone(text: string): void;
  /** Loading failed: coral bar and the reason. */
  setFailed(text: string): void;
  dispose(): void;
}

export interface LoadingBarOptions {
  /** Shown until the first stage is known. */
  readonly label: string;
  /** Id of the root element, for tests and page checks. */
  readonly id?: string;
  /** `bottom`: centred in the lower part of the page. `inline`: in the flow of the parent. Default `inline`. */
  readonly layout?: 'bottom' | 'inline';
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  element.className = className;
  return element;
}

export function createLoadingBar(doc: Document, options: LoadingBarOptions): LoadingBar {
  installEntranceStyles(doc);

  const root = el(doc, 'div', options.layout === 'bottom' ? 'ent-bar' : 'ent-bar ent-bar-inline');
  if (options.id !== undefined) root.id = options.id;
  root.setAttribute('role', 'progressbar');
  root.setAttribute('aria-valuemin', '0');
  root.setAttribute('aria-valuemax', '100');
  root.setAttribute('aria-valuenow', '0');
  root.setAttribute('aria-label', options.label);

  const line = el(doc, 'div', 'ent-bar-line');
  const stageText = el(doc, 'span', 'ent-bar-stage');
  stageText.textContent = options.label;
  const percent = el(doc, 'span', 'ent-bar-percent');
  const check = el(doc, 'span', 'ent-bar-check');
  check.textContent = '\u2713';
  const digits = el(doc, 'span', '');
  digits.textContent = '0';
  const unit = el(doc, 'span', '');
  unit.textContent = '%';
  percent.append(check, digits, unit);
  line.append(stageText, percent);

  const track = el(doc, 'div', 'ent-bar-track');
  const inner = el(doc, 'div', 'ent-bar-inner');
  const lane = el(doc, 'div', 'ent-bar-fill');
  const fill = el(doc, 'div', 'ent-bar-fill-inner');
  lane.append(fill);
  inner.append(lane);
  track.append(inner);
  const note = el(doc, 'div', 'ent-bar-note');
  root.append(line, track, note);

  const view = doc.defaultView;
  let target = 0;
  let shown = 0;
  let frame = 0;
  let lastTime: number | undefined;
  let state: 'loading' | 'done' | 'failed' = 'loading';

  /** The counter catches up with the bar over about half a second. */
  const step = (time: number): void => {
    const dt = lastTime === undefined ? 16 : Math.min(100, time - lastTime);
    lastTime = time;
    shown += (target - shown) * (1 - Math.exp(-dt / 160));
    if (target - shown < 0.004) shown = target;
    digits.textContent = String(Math.floor(shown * 100));
    if (shown < target && view !== null) {
      frame = view.requestAnimationFrame(step);
    } else {
      frame = 0;
      lastTime = undefined;
    }
  };

  const moveTo = (progress: number): void => {
    target = Math.max(target, Math.min(1, Math.max(0, progress)));
    fill.style.transform = `translateX(${(target - 1) * 100}%)`;
    root.setAttribute('aria-valuenow', String(Math.round(target * 100)));
    if (view === null) {
      shown = target;
      digits.textContent = String(Math.floor(shown * 100));
    } else if (frame === 0 && shown < target) {
      frame = view.requestAnimationFrame(step);
    }
  };

  return {
    element: root,
    setProgress(progress, stageTitle) {
      if (state !== 'loading') return;
      if (stageTitle !== undefined && stageTitle !== '') stageText.textContent = stageTitle;
      moveTo(progress);
    },
    setDone(text) {
      if (state === 'done') return;
      state = 'done';
      moveTo(1);
      stageText.textContent = text;
      note.textContent = '';
      root.classList.add('ent-bar-done');
    },
    setFailed(text) {
      if (state !== 'loading') return;
      state = 'failed';
      stageText.textContent = 'Loading failed';
      note.textContent = text;
      root.classList.add('ent-bar-failed');
    },
    dispose() {
      if (frame !== 0) view?.cancelAnimationFrame(frame);
      frame = 0;
      root.remove();
    },
  };
}
