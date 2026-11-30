/** The name of the game. One constant, used by the page title, the logo text and the menus. */
export const GAME_TITLE = 'genx0';

/** The logo picture, served from `public/brand`. Used as it is; the file keeps its old name. */
export const LOGO_URL = '/brand/feral-isle-logo.png';

/** The line under the menus. */
export const TAGLINE: readonly string[] = ['Explore', 'Survive', 'Thrive'];

/** Shared colours, type and motion of every entrance screen. */
export const THEME = {
  colors: {
    /** The page colour before anything is drawn, and the browser's theme colour. */
    sea: '#0c1a17',
    pine: '#10241f',
    pineDeep: '#081410',
    plate: 'rgba(12,29,25,0.9)',
    edge: 'rgba(201,162,90,0.55)',
    gold: '#e3b866',
    goldBright: '#f6d68a',
    goldDeep: '#b8862e',
    bone: '#efe6cf',
    muted: '#b9b29c',
    coral: '#e0705a',
    moss: '#8fb37a',
  },
  fonts: {
    display: '"Bahnschrift","Arial Narrow","Franklin Gothic Medium",system-ui,sans-serif',
    text: '"Segoe UI",system-ui,sans-serif',
  },
  motion: { fade: '600ms', slide: '200ms' },
} as const;

/** Island words for each loading step. `at` is the progress value the game reports when the step starts. */
export const STAGE_NAMES: readonly { readonly at: number; readonly name: string }[] = [
  { at: 0, name: 'Reaching the shore' },
  { at: 0.12, name: 'Lighting the beacon' },
  { at: 0.28, name: 'Charting the island' },
  { at: 0.48, name: 'Laying the ground' },
  { at: 0.66, name: 'Raising the forest' },
  { at: 0.82, name: 'Packing the gear' },
  { at: 0.92, name: 'Waking the wildlife' },
  { at: 0.97, name: 'Warming up' },
  { at: 1, name: 'Island ready' },
];

/** The stage name for a progress value from 0 to 1: the last step that has started. */
export function stageNameAt(progress: number): string {
  let name = STAGE_NAMES[0]?.name ?? '';
  for (const stage of STAGE_NAMES) {
    if (progress >= stage.at) name = stage.name;
  }
  return name;
}

/** Line icons on a 24 by 24 grid, drawn with the text colour. */
export const ICONS = {
  play: 'M7 4.5v15l12-7.5z',
  target: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 6.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11zM12 11a1 1 0 1 0 0 2a1 1 0 1 0 0-2z',
  gear: 'M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7zM12 2.5l1.6 2.6l3-.6l.6 3l2.6 1.6l-1.4 2.9l1.4 2.9l-2.6 1.6l-.6 3l-3-.6L12 21.5l-1.6-2.6l-3 .6l-.6-3l-2.6-1.6l1.4-2.9l-1.4-2.9l2.6-1.6l.6-3l3 .6z',
  exit: 'M10 4H5v16h5M14 8l4 4l-4 4M18 12H9',
  close: 'M6 6l12 12M18 6L6 18',
  back: 'M19 12H5M11 6l-6 6l6 6',
  user: 'M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM4 21c0-4.4 3.6-7 8-7s8 2.6 8 7',
  users: 'M9 5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7zM2.5 20c0-3.9 2.9-6 6.5-6s6.5 2.1 6.5 6M16 5.2a3.3 3.3 0 0 1 0 6.6M18 14.3c2.2.6 3.5 2.6 3.5 5.7',
  door: 'M6 21V3h10v18M6 21h13M13 12v1',
  key: 'M8 10a4 4 0 1 0 0 8a4 4 0 1 0 0-8zM11 11l9-9M16 6l2 2M18 4l2 2',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  speaker: 'M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
  reset: 'M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4',
  check: 'M5 12.5l4.5 4.5L19 7',
  copy: 'M8 8h11v12H8zM5 16V4h11',
  mountain: 'M2 20l7-11l4 6l3-4l6 9z',
  help: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18zM9.6 9.4a2.5 2.5 0 1 1 3.3 2.4c-.6.3-.9.8-.9 1.4v.6M12 16.6v.4',
} as const;
export type IconName = keyof typeof ICONS;

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Icons drawn filled rather than as lines. */
const FILLED: readonly IconName[] = ['play', 'mountain'];

/** One icon as an inline SVG element. Decorative: hidden from screen readers. */
export function createIcon(doc: Document, name: IconName, className = 'ent-icon'): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const path = doc.createElementNS(SVG_NS, 'path');
  path.setAttribute('d', ICONS[name]);
  if (FILLED.includes(name)) {
    path.setAttribute('fill', 'currentColor');
  } else {
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.8');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
  }
  svg.append(path);
  return svg;
}

/** The logo picture with the game title as its text alternative. */
export function createLogo(doc: Document, className: string): HTMLImageElement {
  const logo = doc.createElement('img');
  logo.className = `ent-logo ${className}`;
  logo.src = LOGO_URL;
  logo.alt = GAME_TITLE;
  logo.decoding = 'async';
  logo.draggable = false;
  return logo;
}

/** A button with an icon in front of its text. */
export function createIconButton(doc: Document, options: { readonly text: string; readonly icon?: IconName; readonly id?: string; readonly primary?: boolean; readonly className?: string }): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = ['ent-button', options.primary === true ? 'ent-button-primary' : '', options.className ?? ''].filter((part) => part !== '').join(' ');
  if (options.id !== undefined) button.id = options.id;
  if (options.icon !== undefined) button.append(createIcon(doc, options.icon));
  const label = doc.createElement('span');
  label.className = 'ent-button-text';
  label.textContent = options.text;
  button.append(label);
  return button;
}

/** The small square close button of a panel. */
export function createCloseButton(doc: Document, id: string, label: string): HTMLButtonElement {
  const button = doc.createElement('button');
  button.type = 'button';
  button.id = id;
  button.className = 'ent-close';
  button.setAttribute('aria-label', label);
  button.title = label;
  button.append(createIcon(doc, 'close'));
  return button;
}

/** The decoration around the entrance screens: corner brackets, the tagline and a small mountain mark. Not focusable. */
export function createFrame(doc: Document): HTMLElement {
  const frame = doc.createElement('div');
  frame.className = 'ent-frame';
  frame.setAttribute('aria-hidden', 'true');
  for (const corner of ['tl', 'tr', 'bl', 'br']) {
    const bracket = doc.createElement('span');
    bracket.className = `ent-corner ent-corner-${corner}`;
    frame.append(bracket);
  }
  const tagline = doc.createElement('div');
  tagline.className = 'ent-tagline';
  tagline.textContent = TAGLINE.join('  \u00b7  ');
  frame.append(tagline, createIcon(doc, 'mountain', 'ent-mark-mountain'));
  return frame;
}

const c = THEME.colors;

/** One stylesheet for the loading screen, Home, Room_Choice, the lobby, the loading bars and the panels. */
export const ENTRANCE_CSS = `
:root {
  --ent-sea: ${c.sea};
  --ent-pine: ${c.pine};
  --ent-pine-deep: ${c.pineDeep};
  --ent-plate: ${c.plate};
  --ent-edge: ${c.edge};
  --ent-gold: ${c.gold};
  --ent-gold-bright: ${c.goldBright};
  --ent-gold-deep: ${c.goldDeep};
  --ent-bone: ${c.bone};
  --ent-muted: ${c.muted};
  --ent-coral: ${c.coral};
  --ent-moss: ${c.moss};
  --ent-display: ${THEME.fonts.display};
  --ent-text: ${THEME.fonts.text};
  --ent-fade: ${THEME.motion.fade};
  --ent-slide: ${THEME.motion.slide};
  --ent-cut: 12px;
  --ent-gold-fill: linear-gradient(180deg, #f8dc92 0%, #e8b55a 55%, #c98f34 100%);
  --ent-glow: drop-shadow(0 0 10px rgba(246,214,138,0.45)) drop-shadow(0 0 2px rgba(246,214,138,0.8));
}

.ent-root {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: flex;
  color: var(--ent-bone);
  font: clamp(14px, 0.6vw + 10px, 18px) var(--ent-text);
  opacity: 1;
  transition: opacity var(--ent-fade) ease;
}
.ent-root[hidden], .ent-hidden, .ent-plate[hidden], .ent-panel[hidden], .ent-button[hidden], .ent-close[hidden], .ent-note[hidden] { display: none !important; }
.ent-fading { opacity: 0; pointer-events: none; }

.ent-poster {
  position: fixed;
  inset: 0;
  z-index: 19;
  overflow: hidden;
  background: radial-gradient(ellipse at 50% 38%, #1f3d33 0%, var(--ent-pine) 45%, var(--ent-pine-deep) 100%);
  opacity: 1;
  transition: opacity 800ms ease;
}
.ent-poster.ent-fading { opacity: 0; }
.ent-fog {
  position: absolute;
  left: -50%;
  width: 200%;
  height: 40%;
  background: radial-gradient(ellipse at 50% 50%, rgba(239,230,207,0.07), rgba(239,230,207,0) 70%);
  animation: ent-drift 60s linear infinite;
}
.ent-fog-a { top: 18%; }
.ent-fog-b { top: 52%; animation-duration: 90s; animation-direction: reverse; }
@keyframes ent-drift {
  from { transform: translateX(-10%); }
  to { transform: translateX(10%); }
}

.ent-veil {
  position: fixed;
  inset: 0;
  z-index: 19;
  pointer-events: none;
  background:
    radial-gradient(ellipse at 18% 45%, rgba(8,20,16,0.55) 0%, rgba(8,20,16,0) 55%),
    linear-gradient(180deg, rgba(8,20,16,0.25) 0%, rgba(8,20,16,0) 30%, rgba(8,20,16,0) 70%, rgba(8,20,16,0.45) 100%);
}

.ent-frame { position: fixed; inset: 0; z-index: 21; pointer-events: none; color: var(--ent-gold); }
.ent-corner { position: absolute; width: clamp(28px, 4vw, 56px); height: clamp(28px, 4vw, 56px); border: 0 solid rgba(227,184,102,0.6); }
.ent-corner-tl { top: 14px; left: 14px; border-top-width: 1px; border-left-width: 1px; }
.ent-corner-tr { top: 14px; right: 14px; border-top-width: 1px; border-right-width: 1px; }
.ent-corner-bl { bottom: 14px; left: 14px; border-bottom-width: 1px; border-left-width: 1px; }
.ent-corner-br { bottom: 14px; right: 14px; border-bottom-width: 1px; border-right-width: 1px; }
.ent-tagline {
  position: absolute;
  left: 50%;
  bottom: clamp(16px, 3vh, 32px);
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 16px;
  white-space: pre;
  color: var(--ent-bone);
  font: 500 clamp(10px, 0.4vw + 8px, 13px) var(--ent-display);
  letter-spacing: 0.4em;
  text-transform: uppercase;
  text-shadow: 0 1px 4px rgba(0,0,0,0.8);
}
.ent-tagline::before, .ent-tagline::after { content: ''; width: clamp(40px, 12vw, 220px); height: 1px; background: linear-gradient(90deg, rgba(227,184,102,0), rgba(227,184,102,0.7)); }
.ent-tagline::after { transform: scaleX(-1); }
.ent-mark-mountain { position: absolute; right: clamp(24px, 4vw, 64px); bottom: clamp(18px, 3vh, 32px); width: 34px; height: 34px; color: rgba(239,230,207,0.85); }
@media (max-width: 720px) { .ent-mark-mountain { display: none; } }

.ent-logo { display: block; height: auto; user-select: none; -webkit-user-drag: none; }
.ent-logo-loading { width: min(720px, 72vw); }
.ent-logo-home { width: clamp(260px, 32vw, 560px); }
.ent-logo-card { width: min(320px, 70%); margin: 0 auto; }

.ent-icon { width: 1.25em; height: 1.25em; flex: none; }

.ent-loading {
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding-bottom: 18vh;
  box-sizing: border-box;
}

.ent-home {
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: clamp(18px, 4vh, 44px);
  padding: 0 clamp(20px, 6vw, 120px) clamp(40px, 8vh, 96px);
  box-sizing: border-box;
}
.ent-menu {
  display: flex;
  flex-direction: column;
  gap: clamp(8px, 1.4vh, 14px);
  width: min(340px, 100%);
}
.ent-menu .ent-button { padding: 0.85em 1.4em; }
@media (max-width: 720px) {
  .ent-home { align-items: center; }
  .ent-menu { align-items: stretch; }
}

.ent-button {
  --ent-shape: polygon(var(--ent-cut) 0, 100% 0, calc(100% - var(--ent-cut)) 100%, 0 100%);
  --ent-btn-edge: var(--ent-edge);
  --ent-btn-fill: linear-gradient(180deg, rgba(20,44,38,0.92), rgba(10,26,22,0.92));
  position: relative;
  isolation: isolate;
  display: flex;
  align-items: center;
  gap: 0.8em;
  padding: 0.7em 1.4em;
  border: 0;
  background: none;
  color: var(--ent-bone);
  font: 600 1em var(--ent-display);
  letter-spacing: 0.1em;
  text-align: left;
  text-transform: uppercase;
  cursor: pointer;
  /* Only the slide is animated. The colours change at once, so the lit button always matches the focus and the pointer, even while the island makes frames slow. */
  transition: transform var(--ent-slide) ease;
}
.ent-button::before, .ent-button::after { content: ''; position: absolute; clip-path: var(--ent-shape); pointer-events: none; }
.ent-button::before { inset: 0; z-index: -2; background: var(--ent-btn-edge); }
.ent-button::after { inset: 1px; z-index: -1; background: var(--ent-btn-fill); }
.ent-button:hover, .ent-button:focus-visible, .ent-button.ent-current, .ent-button-primary {
  --ent-btn-edge: var(--ent-gold-bright);
  --ent-btn-fill: var(--ent-gold-fill);
  color: #1c160b;
  filter: var(--ent-glow);
}
.ent-button:hover { transform: translateX(3px); }
/* While the pointer is on a button, only that button is lit: the focused or primary one goes dark until the pointer leaves. */
.ent-menu:has(.ent-button:hover) .ent-button:not(:hover), .ent-plate:has(.ent-button:not(.ent-segment):hover) .ent-button:not(:hover):not(.ent-segment) {
  --ent-btn-edge: var(--ent-edge);
  --ent-btn-fill: linear-gradient(180deg, rgba(20,44,38,0.92), rgba(10,26,22,0.92));
  color: var(--ent-bone);
  filter: none;
}
.ent-button:focus-visible { outline: none; }
.ent-button:focus-visible .ent-button-text { text-decoration: underline; text-underline-offset: 4px; }
.ent-button:disabled { opacity: 0.5; cursor: default; transform: none; filter: none; }
.ent-button-center { justify-content: center; text-align: center; }
.ent-button-big { font-size: 1.15em; padding: 0.85em 2em; }
.ent-button-small { font-size: 0.8em; padding: 0.6em 1.1em; }

.ent-close {
  --ent-shape: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px);
  position: relative;
  isolation: isolate;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ent-bone);
  cursor: pointer;
}
.ent-close::before, .ent-close::after { content: ''; position: absolute; clip-path: var(--ent-shape); }
.ent-close::before { inset: 0; z-index: -2; background: var(--ent-gold); }
.ent-close::after { inset: 1px; z-index: -1; background: var(--ent-pine); }
.ent-close:hover, .ent-close:focus-visible { outline: none; filter: var(--ent-glow); color: var(--ent-gold-bright); }
.ent-close .ent-icon { width: 20px; height: 20px; }

.ent-plate {
  --ent-shape: polygon(18px 0, calc(100% - 18px) 0, 100% 18px, 100% calc(100% - 18px), calc(100% - 18px) 100%, 18px 100%, 0 calc(100% - 18px), 0 18px);
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  gap: clamp(10px, 1.6vh, 16px);
  width: min(460px, 92vw);
  max-height: 86vh;
  overflow-y: auto;
  padding: clamp(18px, 3vw, 32px);
  box-sizing: border-box;
  color: var(--ent-bone);
  filter: drop-shadow(0 10px 30px rgba(0,0,0,0.55));
}
.ent-plate::before, .ent-plate::after { content: ''; position: absolute; clip-path: var(--ent-shape); pointer-events: none; }
.ent-plate::before { inset: 0; z-index: -2; background: linear-gradient(135deg, var(--ent-gold-bright), var(--ent-gold-deep) 40%, var(--ent-gold) 70%, var(--ent-gold-deep)); }
.ent-plate::after { inset: 2px; z-index: -1; background: radial-gradient(ellipse at 50% 0%, rgba(32,62,52,0.97), rgba(10,24,20,0.97) 70%); }

.ent-rooms { align-items: center; justify-content: center; padding-bottom: 6vh; box-sizing: border-box; }
.ent-card-wrap { position: relative; display: flex; flex-direction: column; align-items: center; width: min(520px, 92vw); }
.ent-card-wrap > .ent-logo-card { position: relative; z-index: 1; margin-bottom: clamp(-40px, -4vh, -20px); }
.ent-card-wrap > .ent-plate { width: 100%; padding-top: clamp(36px, 6vh, 56px); }
.ent-card-close { position: absolute; top: clamp(60px, 9vh, 96px); right: -6px; z-index: 2; }

.ent-field { display: grid; grid-template-columns: 2em 1fr; column-gap: 12px; row-gap: 6px; align-items: center; }
.ent-field > .ent-field-icon { grid-row: 1 / span 2; align-self: start; width: 1.6em; height: 1.6em; margin-top: 0.1em; color: var(--ent-gold); }
.ent-field > * { min-width: 0; }
.ent-label { font: 600 0.8em var(--ent-display); letter-spacing: 0.12em; text-transform: uppercase; color: var(--ent-bone); }
.ent-input {
  padding: 10px 12px;
  border: 1px solid rgba(201,162,90,0.35);
  border-radius: 2px;
  background: rgba(6,16,13,0.85);
  color: var(--ent-bone);
  font: inherit;
  min-width: 0;
}
.ent-input::placeholder { color: rgba(185,178,156,0.7); }
.ent-input:focus-visible { outline: none; border-color: var(--ent-gold-bright); box-shadow: 0 0 0 1px var(--ent-gold-bright), 0 0 10px rgba(246,214,138,0.3); }
.ent-row { display: flex; gap: 8px; align-items: stretch; }
.ent-row > .ent-input { flex: 1; }
.ent-divider { display: flex; align-items: center; gap: 12px; color: var(--ent-gold); font: 600 0.78em var(--ent-display); letter-spacing: 0.2em; text-transform: uppercase; }
.ent-divider::before, .ent-divider::after { content: ''; flex: 1; height: 1px; background: linear-gradient(90deg, rgba(227,184,102,0), rgba(227,184,102,0.6)); }
.ent-divider::after { transform: scaleX(-1); }
.ent-message { min-height: 1.4em; color: var(--ent-gold-bright); white-space: pre-wrap; text-align: center; }
.ent-message:empty { min-height: 0; }
.ent-problem { color: var(--ent-coral); font-size: 0.85em; }
.ent-problem:empty { display: none; }

.ent-bar {
  position: fixed;
  left: 50%;
  bottom: clamp(70px, 14vh, 160px);
  z-index: 21;
  width: min(900px, 86vw);
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  gap: 0;
  color: var(--ent-bone);
  font: 600 clamp(12px, 0.4vw + 10px, 16px) var(--ent-display);
  letter-spacing: 0.04em;
}
.ent-bar-line { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
.ent-bar-stage, .ent-bar-percent {
  --ent-shape: polygon(0 0, calc(100% - 14px) 0, 100% 100%, 0 100%);
  position: relative;
  isolation: isolate;
  padding: 0.45em 2.2em 0.4em 1em;
  min-width: 10em;
}
.ent-bar-percent { --ent-shape: polygon(14px 0, 100% 0, 100% 100%, 0 100%); padding: 0.45em 1em 0.4em 2.2em; min-width: 0; text-align: right; font-variant-numeric: tabular-nums; }
.ent-bar-stage::before, .ent-bar-percent::before { content: ''; position: absolute; inset: 0; z-index: -2; background: var(--ent-edge); clip-path: var(--ent-shape); }
.ent-bar-stage::after, .ent-bar-percent::after { content: ''; position: absolute; inset: 1px 1px 0; z-index: -1; background: rgba(12,29,25,0.95); clip-path: var(--ent-shape); }
.ent-bar-track {
  --ent-shape: polygon(16px 0, calc(100% - 16px) 0, 100% 50%, calc(100% - 16px) 100%, 16px 100%, 0 50%);
  position: relative;
  height: 26px;
  clip-path: var(--ent-shape);
  background: linear-gradient(90deg, var(--ent-gold-deep), var(--ent-gold-bright) 50%, var(--ent-gold-deep));
}
.ent-bar-inner {
  position: absolute;
  inset: 2px;
  clip-path: polygon(15px 0, calc(100% - 15px) 0, 100% 50%, calc(100% - 15px) 100%, 15px 100%, 0 50%);
  background: rgba(6,16,13,0.96);
  overflow: hidden;
}
.ent-bar-fill {
  position: absolute;
  inset: 5px 14px;
  overflow: hidden;
}
.ent-bar-fill-inner {
  position: absolute;
  inset: 0;
  background: var(--ent-gold-fill);
  transform: translateX(-100%);
  transition: transform var(--ent-slide) ease;
}
.ent-bar-fill-inner::after {
  content: '';
  position: absolute;
  top: -4px;
  right: -2px;
  bottom: -4px;
  width: 26px;
  background: radial-gradient(ellipse at 100% 50%, rgba(255,246,210,0.95) 0 2px, rgba(246,214,138,0.6) 5px, rgba(246,214,138,0) 70%);
}
.ent-bar-check { display: none; margin-right: 6px; color: var(--ent-moss); }
.ent-bar-done .ent-bar-check { display: inline; }
.ent-bar-note { margin-top: 8px; color: var(--ent-coral); font-weight: 500; text-align: center; }
.ent-bar-note:empty { display: none; }
.ent-bar-done .ent-bar-fill-inner::after, .ent-bar-failed .ent-bar-fill-inner::after { display: none; }
.ent-bar-failed .ent-bar-fill-inner { background: var(--ent-coral); }
.ent-bar-inline { position: static; width: auto; transform: none; font-size: 0.85em; }
.ent-bar-inline .ent-bar-track { height: 18px; }
.ent-bar-inline .ent-bar-fill { inset: 4px 12px; }
.ent-bar-inline .ent-bar-stage { min-width: 0; }

.ent-lobby-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border: 1px solid rgba(201,162,90,0.25);
  background: rgba(6,16,13,0.6);
}
.ent-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2em;
  height: 2em;
  border-radius: 50%;
  background: var(--ent-pine);
  border: 1px solid var(--ent-gold);
  color: var(--ent-gold-bright);
  font-weight: 700;
}
.ent-chip {
  padding: 1px 8px;
  border: 1px solid var(--ent-gold);
  color: var(--ent-gold);
  font-size: 0.75em;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.ent-panel {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: 30;
  width: min(640px, 92vw);
  max-height: 86vh;
  transform: translate(-50%, -50%);
  color: var(--ent-bone);
  font: clamp(13px, 0.4vw + 10px, 16px) var(--ent-text);
}
.ent-panel.ent-plate { position: fixed; }
.ent-panel-side { left: auto; right: clamp(16px, 6vw, 120px); transform: translateY(-50%); }
@media (max-width: 1000px) { .ent-panel-side { right: auto; left: 50%; transform: translate(-50%, -50%); } }
.ent-panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin: calc(-1 * clamp(18px, 3vw, 32px)) 0 4px; }
.ent-panel-tab {
  --ent-shape: polygon(0 0, 100% 0, calc(100% - 22px) 100%, 22px 100%);
  position: relative;
  isolation: isolate;
  display: inline-flex;
  align-items: center;
  gap: 12px;
  padding: 10px 44px;
  color: var(--ent-bone);
  font: 700 1.25em var(--ent-display);
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.ent-panel-tab::before, .ent-panel-tab::after { content: ''; position: absolute; clip-path: var(--ent-shape); }
.ent-panel-tab::before { inset: 0; z-index: -2; background: var(--ent-gold); }
.ent-panel-tab::after { inset: 0 2px 2px; z-index: -1; background: var(--ent-pine); }
.ent-panel-tab .ent-icon { color: var(--ent-gold); width: 1.3em; height: 1.3em; }
.ent-panel-head .ent-close { margin-top: clamp(10px, 1.6vw, 18px); }
.ent-section { display: flex; flex-direction: column; gap: 12px; padding: 14px 0; border-bottom: 1px solid rgba(201,162,90,0.22); }
.ent-section:last-of-type { border-bottom: 0; }
.ent-section-title { display: flex; align-items: center; gap: 10px; font: 600 0.9em var(--ent-display); letter-spacing: 0.12em; text-transform: uppercase; }
.ent-section-title .ent-icon { color: var(--ent-bone); }
.ent-segments { display: flex; gap: 10px; flex-wrap: wrap; }
.ent-segment {
  --ent-shape: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px);
  flex: 1;
  min-width: 6em;
  justify-content: center;
  text-align: center;
  font-size: 0.85em;
}
.ent-segment[aria-pressed="true"] { --ent-btn-edge: var(--ent-gold-bright); --ent-btn-fill: linear-gradient(180deg, rgba(120,86,30,0.9), rgba(70,50,18,0.9)); color: var(--ent-gold-bright); filter: var(--ent-glow); }
.ent-segment:hover:not([aria-pressed="true"]), .ent-segment:focus-visible:not([aria-pressed="true"]) { --ent-btn-edge: var(--ent-gold); --ent-btn-fill: linear-gradient(180deg, rgba(20,44,38,0.92), rgba(10,26,22,0.92)); color: var(--ent-gold-bright); filter: none; transform: none; }
.ent-slider-row { display: grid; grid-template-columns: minmax(8em, auto) 1fr 3.5em; align-items: center; gap: 14px; padding-left: 2em; font: 500 0.8em var(--ent-display); letter-spacing: 0.08em; text-transform: uppercase; }
.ent-slider-row output { text-align: right; font-variant-numeric: tabular-nums; }
.ent-range { -webkit-appearance: none; appearance: none; width: 100%; height: 18px; background: transparent; cursor: pointer; }
.ent-range::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, var(--ent-gold) 0 var(--ent-pct, 50%), rgba(239,230,207,0.18) var(--ent-pct, 50%)); }
.ent-range::-moz-range-track { height: 4px; border-radius: 2px; background: rgba(239,230,207,0.18); }
.ent-range::-moz-range-progress { height: 4px; border-radius: 2px; background: var(--ent-gold); }
.ent-range::-webkit-slider-thumb { -webkit-appearance: none; width: 16px; height: 16px; margin-top: -6px; border-radius: 50%; background: var(--ent-gold-bright); border: 2px solid var(--ent-gold-deep); box-shadow: 0 0 8px rgba(246,214,138,0.6); }
.ent-range::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: var(--ent-gold-bright); border: 2px solid var(--ent-gold-deep); box-shadow: 0 0 8px rgba(246,214,138,0.6); }
.ent-range:focus-visible { outline: 1px solid var(--ent-gold-bright); outline-offset: 4px; }
.ent-panel-foot { display: flex; justify-content: flex-end; gap: 14px; flex-wrap: wrap; padding-top: 10px; }
.ent-note { color: var(--ent-muted); font-size: 0.8em; }
.ent-panel-scroll { overflow: hidden; height: min(640px, 86vh); }
.ent-credits-text {
  flex: 1 1 auto;
  min-height: 0;
  margin: 0;
  padding-right: 10px;
  overflow-y: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font: 12px/1.45 ui-monospace, monospace;
  color: var(--ent-bone);
  scrollbar-width: thin;
  scrollbar-color: var(--ent-gold) rgba(6,16,13,0.8);
}
.ent-credits-text::-webkit-scrollbar { width: 8px; }
.ent-credits-text::-webkit-scrollbar-track { background: rgba(6,16,13,0.8); }
.ent-credits-text::-webkit-scrollbar-thumb { background: var(--ent-gold-deep); border-radius: 4px; }

.ent-black {
  position: fixed;
  inset: 0;
  z-index: 40;
  background: #000;
  opacity: 0;
  pointer-events: none;
  transition: opacity 200ms ease;
}
.ent-black.ent-on { opacity: 1; pointer-events: auto; }

.entrance-active .corner-button { display: none; }
.entrance-active > [id^="hud-"]:not(#hud-fatal) { visibility: hidden; }

@media (prefers-reduced-motion: reduce) {
  .ent-fog { animation: none; }
  .ent-root, .ent-poster, .ent-button, .ent-bar-fill-inner, .ent-black {
    transition: none;
  }
  .ent-button:hover { transform: none; }
}
`;

const STYLE_ID = 'entrance-theme-style';

/**
 * Adds the stylesheet once. Calling it again reuses the same element, and puts the current text in it when it differs
 * (a reloaded module in the dev server brings new CSS; the old text must not stay). The returned function removes it.
 */
export function installEntranceStyles(doc: Document): () => void {
  const existing = doc.getElementById(STYLE_ID);
  const style = existing ?? doc.createElement('style');
  if (style.textContent !== ENTRANCE_CSS) style.textContent = ENTRANCE_CSS;
  if (existing === null) {
    style.id = STYLE_ID;
    (doc.head ?? doc.documentElement).append(style);
  }
  return () => {
    style.remove();
  };
}