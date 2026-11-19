/**
 * An animated bar that shows how far the island has loaded: a segmented, glowing gauge with moving stripes, a light that
 * sweeps over the filled part, a bright leading edge, a counter that counts up, and a flash when loading is done.
 *
 * The moving parts are CSS animations of `transform` and `opacity` only. The browser runs those off the main thread,
 * so the bar keeps moving while a heavy loading step holds the page for a moment. Text is always set as text, never HTML.
 */
export interface LoadingBar {
  readonly element: HTMLElement;
  /** How far loading has got, from 0 to 1, and the stage it is in. The bar only moves forward. */
  setProgress(progress: number, stage?: string): void;
  /** Loading is done: full bar, green, and a flash. */
  setDone(text: string): void;
  /** Loading failed: red bar and the reason. */
  setFailed(text: string): void;
  dispose(): void;
}

export interface LoadingBarOptions {
  /** Shown until the first stage is known. */
  readonly label: string;
  /** Id of the root element, for tests and page checks. */
  readonly id?: string;
}

const STYLES_ID = 'loading-bar-styles';

/** Horizontal repeat of the 135° stripes (16 px apart along the stripe direction), so their loop has no jump. */
const STRIPE_REPEAT_PX = 22.627;

const CSS = `
@keyframes lb-stripes { from { transform: translateX(-${STRIPE_REPEAT_PX}px); } to { transform: translateX(0); } }
@keyframes lb-shimmer { 0% { transform: translateX(-120%); } 60%, 100% { transform: translateX(420%); } }
@keyframes lb-scan { 0% { transform: translateX(-30px); opacity: 0; } 15% { opacity: 1; } 85% { opacity: 1; } 100% { transform: translateX(var(--lb-track-width, 400px)); opacity: 0; } }
@keyframes lb-flare { 0%, 100% { opacity: 0.75; } 50% { opacity: 1; } }
@keyframes lb-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
@keyframes lb-flash { 0% { opacity: 0; transform: translateX(-100%); } 25% { opacity: 1; } 100% { opacity: 0; transform: translateX(100%); } }
@keyframes lb-pop { 0% { transform: scale(0.6); opacity: 0; } 60% { transform: scale(1.25); opacity: 1; } 100% { transform: scale(1); opacity: 1; } }
@keyframes lb-glow { 0% { opacity: 0; } 30% { opacity: 1; } 100% { opacity: 0; } }

.lb-root { display: flex; flex-direction: column; gap: 7px; user-select: none; }
.lb-head { display: flex; align-items: flex-end; justify-content: space-between; gap: 12px; }
.lb-stage { display: flex; align-items: center; gap: 8px; min-width: 0; color: #ffaa00; font: 700 11px/1.2 system-ui, sans-serif; letter-spacing: 2px; text-transform: uppercase; }
.lb-stage-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.lb-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #ffaa00; box-shadow: 0 0 8px #ffaa00; animation: lb-blink 1.1s ease-in-out infinite; }
.lb-check { display: none; flex: none; color: #3dffa8; font-size: 13px; text-shadow: 0 0 8px #3dffa8; }
.lb-percent { flex: none; color: #fff; font: 800 22px/1 ui-monospace, Consolas, monospace; letter-spacing: 1px; text-shadow: 0 0 12px rgba(0, 240, 255, 0.65); font-variant-numeric: tabular-nums; }
.lb-unit { color: #00f0ff; font-size: 13px; margin-left: 2px; }

.lb-glow-wrap { position: relative; filter: drop-shadow(0 0 6px rgba(0, 240, 255, 0.35)); }
.lb-track {
  position: relative; height: 14px; overflow: hidden;
  background: linear-gradient(180deg, rgba(0, 28, 44, 0.95), rgba(0, 12, 22, 0.95));
  border: 1px solid rgba(0, 240, 255, 0.4);
  clip-path: polygon(0 0, calc(100% - 9px) 0, 100% 9px, 100% 100%, 9px 100%, 0 calc(100% - 9px));
}
.lb-scan { position: absolute; top: 0; bottom: 0; left: 0; width: 30px; background: linear-gradient(90deg, transparent, rgba(0, 240, 255, 0.45), transparent); animation: lb-scan 1.8s linear infinite; }
.lb-fill { position: absolute; inset: 0; overflow: hidden; transform: translateX(calc((var(--lb-p, 0) - 1) * 100%)); transition: transform 0.7s cubic-bezier(0.22, 1, 0.36, 1); }
.lb-fill-inner { position: absolute; inset: 0; overflow: hidden; transform: translateX(calc((1 - var(--lb-p, 0)) * 100%)); transition: transform 0.7s cubic-bezier(0.22, 1, 0.36, 1); background: linear-gradient(90deg, #ff4400 0%, #ffaa00 42%, #00f0ff 92%, #e8ffff 100%); }
.lb-stripes { position: absolute; top: 0; bottom: 0; left: -${STRIPE_REPEAT_PX * 2}px; right: -${STRIPE_REPEAT_PX * 2}px; background: repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.2) 0 8px, transparent 8px 16px); animation: lb-stripes 0.7s linear infinite; transition: opacity 0.4s; }
.lb-shimmer { position: absolute; top: 0; bottom: 0; left: 0; width: 24%; background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.6), transparent); animation: lb-shimmer 2.6s ease-in-out infinite; }
.lb-flare { position: absolute; top: 0; bottom: 0; right: 0; width: 46px; background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.85)); animation: lb-flare 0.9s ease-in-out infinite; }
.lb-flare::after { content: ''; position: absolute; top: 0; bottom: 0; right: 0; width: 3px; background: #fff; box-shadow: 0 0 10px 3px #00f0ff; }
.lb-ticks { position: absolute; inset: 0; pointer-events: none; background: repeating-linear-gradient(90deg, transparent 0 calc(10% - 2px), rgba(0, 0, 0, 0.55) calc(10% - 2px) 10%); }
.lb-flash { position: absolute; inset: 0; opacity: 0; pointer-events: none; background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.95), transparent); }
.lb-burst { position: absolute; inset: -6px; opacity: 0; pointer-events: none; border-radius: 4px; box-shadow: 0 0 22px 6px rgba(61, 255, 168, 0.7); }
.lb-note { color: #7997b5; font: 11px/1.35 ui-monospace, Consolas, monospace; letter-spacing: 0.5px; }
.lb-note:empty { display: none; }

.lb-done .lb-fill-inner { background: linear-gradient(90deg, #00b86b 0%, #3dffa8 55%, #00f0ff 100%); }
.lb-done .lb-stripes, .lb-done .lb-shimmer, .lb-done .lb-scan, .lb-failed .lb-stripes, .lb-failed .lb-shimmer, .lb-failed .lb-scan { opacity: 0; animation: none; }
.lb-done .lb-flare, .lb-failed .lb-flare { display: none; }
.lb-done .lb-flash { animation: lb-flash 0.9s ease-out 1; }
.lb-done .lb-burst { animation: lb-glow 1.3s ease-out 1; }
.lb-done .lb-stage { color: #3dffa8; }
.lb-done .lb-dot { display: none; }
.lb-done .lb-check { display: inline-block; animation: lb-pop 0.45s ease-out 1; }
.lb-done .lb-percent { text-shadow: 0 0 12px rgba(61, 255, 168, 0.75); }
.lb-done .lb-unit { color: #3dffa8; }
.lb-done .lb-glow-wrap { filter: drop-shadow(0 0 7px rgba(61, 255, 168, 0.5)); }

.lb-failed .lb-fill-inner { background: linear-gradient(90deg, #8a0f24, #ff2d55); }
.lb-failed .lb-stage, .lb-failed .lb-note { color: #ff6b81; }
.lb-failed .lb-dot { background: #ff2d55; box-shadow: 0 0 8px #ff2d55; animation: none; }
.lb-failed .lb-glow-wrap { filter: drop-shadow(0 0 6px rgba(255, 45, 85, 0.45)); }

@media (prefers-reduced-motion: reduce) {
  .lb-stripes, .lb-shimmer, .lb-scan, .lb-flare, .lb-dot, .lb-flash, .lb-burst, .lb-check { animation: none !important; }
  .lb-fill, .lb-fill-inner { transition: none; }
}
`;

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  element.className = className;
  return element;
}

export function createLoadingBar(doc: Document, options: LoadingBarOptions): LoadingBar {
  if (doc.getElementById(STYLES_ID) === null) {
    const style = doc.createElement('style');
    style.id = STYLES_ID;
    style.textContent = CSS;
    doc.head.append(style);
  }

  const root = el(doc, 'div', 'lb-root');
  if (options.id !== undefined) root.id = options.id;
  root.setAttribute('role', 'progressbar');
  root.setAttribute('aria-valuemin', '0');
  root.setAttribute('aria-valuemax', '100');
  root.setAttribute('aria-valuenow', '0');
  root.setAttribute('aria-label', options.label);

  const head = el(doc, 'div', 'lb-head');
  const stage = el(doc, 'div', 'lb-stage');
  const dot = el(doc, 'span', 'lb-dot');
  const check = el(doc, 'span', 'lb-check');
  check.textContent = '\u2713';
  const stageText = el(doc, 'span', 'lb-stage-text');
  stageText.textContent = options.label;
  stage.append(dot, check, stageText);
  const percent = el(doc, 'div', 'lb-percent');
  const digits = el(doc, 'span', '');
  digits.textContent = '0';
  const unit = el(doc, 'span', 'lb-unit');
  unit.textContent = '%';
  percent.append(digits, unit);
  head.append(stage, percent);

  const glowWrap = el(doc, 'div', 'lb-glow-wrap');
  const track = el(doc, 'div', 'lb-track');
  const scan = el(doc, 'div', 'lb-scan');
  const fill = el(doc, 'div', 'lb-fill');
  const fillInner = el(doc, 'div', 'lb-fill-inner');
  fillInner.append(el(doc, 'div', 'lb-stripes'), el(doc, 'div', 'lb-shimmer'));
  fill.append(fillInner, el(doc, 'div', 'lb-flare'));
  track.append(scan, fill, el(doc, 'div', 'lb-ticks'), el(doc, 'div', 'lb-flash'));
  glowWrap.append(track, el(doc, 'div', 'lb-burst'));

  const note = el(doc, 'div', 'lb-note');
  root.append(head, glowWrap, note);

  const view = doc.defaultView;
  let target = 0;
  let shown = 0;
  let frame = 0;
  let lastTime: number | undefined;
  let state: 'loading' | 'done' | 'failed' = 'loading';

  // The scan light crosses the whole empty track, whatever its width.
  const measure = (): void => {
    const width = track.clientWidth;
    if (width > 0) root.style.setProperty('--lb-track-width', `${width + 30}px`);
  };
  const resizeObserver = view !== null && 'ResizeObserver' in view ? new view.ResizeObserver(measure) : undefined;
  resizeObserver?.observe(track);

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
    root.style.setProperty('--lb-p', String(target));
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
      root.classList.add('lb-done');
    },
    setFailed(text) {
      if (state !== 'loading') return;
      state = 'failed';
      stageText.textContent = 'Loading failed';
      note.textContent = text;
      root.classList.add('lb-failed');
    },
    dispose() {
      if (frame !== 0) view?.cancelAnimationFrame(frame);
      frame = 0;
      resizeObserver?.disconnect();
      root.remove();
    },
  };
}
