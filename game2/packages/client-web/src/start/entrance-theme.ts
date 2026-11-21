/** The working title. One constant, so the final name is a one-line change. */
export const GAME_TITLE = 'Feral Isle';

/** Shared colours, type and motion of every entrance screen. */
export const THEME = {
  colors: {
    sea: '#0e3b43',
    seaDeep: '#08252b',
    moss: '#2f5d4a',
    sand: '#e8dcc0',
    bone: '#f4efe2',
    amber: '#e8a33d',
    coral: '#e0605a',
    plate: 'rgba(8,37,43,0.72)',
  },
  fonts: {
    display: '"Arial Narrow","Franklin Gothic Medium",Impact,system-ui,sans-serif',
    text: 'system-ui,"Segoe UI",sans-serif',
  },
  radius: '3px',
  motion: { fade: '600ms', slide: '240ms' },
} as const;

/** Short lines shown one at a time on the loading screen. */
export const TIPS: readonly string[] = [
  'Eagles can dive from above.',
  'Stay low near the shore to keep your footsteps quiet.',
  'A friend with a code is one click away.',
  'Snakes hear more than they see.',
  'The high ground shows the whole island.',
  'Reload behind cover, not in the open.',
];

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

/** The tip for a rotation index. Any integer is valid, negative ones included. */
export function tipAt(index: number): string {
  const count = TIPS.length;
  const slot = ((Math.trunc(index) % count) + count) % count;
  return TIPS[slot] ?? '';
}

const c = THEME.colors;

/** One stylesheet for the loading screen, Home, Room_Choice, the lobby, the bottom bar and the panels. */
export const ENTRANCE_CSS = `
:root {
  --ent-sea: ${c.sea};
  --ent-sea-deep: ${c.seaDeep};
  --ent-moss: ${c.moss};
  --ent-sand: ${c.sand};
  --ent-bone: ${c.bone};
  --ent-amber: ${c.amber};
  --ent-coral: ${c.coral};
  --ent-plate: ${c.plate};
  --ent-display: ${THEME.fonts.display};
  --ent-text: ${THEME.fonts.text};
  --ent-radius: ${THEME.radius};
  --ent-fade: ${THEME.motion.fade};
  --ent-slide: ${THEME.motion.slide};
}

.ent-root {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: flex;
  color: var(--ent-bone);
  font: clamp(14px, 1.1vw + 10px, 18px) var(--ent-text);
  opacity: 1;
  transition: opacity var(--ent-fade) ease;
}
.ent-root[hidden], .ent-hidden { display: none; }
.ent-fading { opacity: 0; pointer-events: none; }

.ent-poster {
  position: fixed;
  inset: 0;
  z-index: 19;
  overflow: hidden;
  background: linear-gradient(180deg, #cfe3dc 0%, #6fa7a3 38%, var(--ent-sea) 72%, var(--ent-sea-deep) 100%);
  opacity: 1;
  transition: opacity 800ms ease;
}
.ent-poster.ent-fading { opacity: 0; }
.ent-fog {
  position: absolute;
  left: -50%;
  width: 200%;
  height: 40%;
  background: radial-gradient(ellipse at 50% 50%, rgba(244,239,226,0.35), rgba(244,239,226,0) 70%);
  animation: ent-drift 60s linear infinite;
}
.ent-fog-a { top: 18%; }
.ent-fog-b { top: 46%; animation-duration: 90s; animation-direction: reverse; opacity: 0.7; }
@keyframes ent-drift {
  from { transform: translateX(-10%); }
  to { transform: translateX(10%); }
}

.ent-title {
  margin: 0;
  font-family: var(--ent-display);
  font-weight: 900;
  font-size: clamp(36px, 7vw + 8px, 112px);
  letter-spacing: 0.16em;
  text-transform: uppercase;
  line-height: 1;
  color: var(--ent-bone);
  text-shadow: 0 0 2px rgba(8,37,43,0.95), 0 1px 4px rgba(8,37,43,0.9), 0 2px 16px rgba(8,37,43,0.8);
}
.ent-tip {
  min-height: 1.5em;
  margin: 0;
  max-width: min(60ch, 90vw);
  text-align: center;
  padding: 0.3em 0.8em;
  background: var(--ent-plate);
  border-radius: var(--ent-radius);
  color: var(--ent-sand);
  transition: opacity var(--ent-slide) ease;
}
.ent-tip:empty { visibility: hidden; }

.ent-loading {
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: clamp(12px, 3vh, 32px);
  padding-top: clamp(48px, 18vh, 220px);
}

.ent-home {
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: clamp(20px, 4vh, 48px);
  padding: 0 clamp(20px, 8vw, 160px);
}
.ent-menu {
  display: flex;
  flex-direction: column;
  gap: clamp(8px, 1.4vh, 16px);
  width: min(320px, 100%);
}
@media (max-width: 720px) {
  .ent-home { align-items: center; text-align: center; }
  .ent-menu { align-items: stretch; }
}

.ent-rooms { align-items: center; justify-content: center; }
.ent-plate {
  display: flex;
  flex-direction: column;
  gap: clamp(10px, 1.6vh, 18px);
  width: min(440px, 92vw);
  max-height: 88vh;
  overflow-y: auto;
  padding: clamp(16px, 3vw, 32px);
  background: var(--ent-plate);
  border: 1px solid rgba(232,220,192,0.35);
  border-radius: var(--ent-radius);
  box-sizing: border-box;
}
.ent-label { font-weight: 600; font-size: 0.85em; color: var(--ent-sand); }
.ent-input {
  padding: 10px 12px;
  border: 1px solid rgba(232,220,192,0.5);
  border-radius: var(--ent-radius);
  background: var(--ent-sea-deep);
  color: var(--ent-bone);
  font: inherit;
  min-width: 0;
}
.ent-input:focus-visible { outline: 2px solid var(--ent-amber); outline-offset: 1px; }
.ent-row { display: flex; gap: 8px; }
.ent-row > .ent-input { flex: 1; }
.ent-link {
  align-self: flex-start;
  background: none;
  border: 0;
  padding: 4px 0;
  color: var(--ent-amber);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
.ent-link:focus-visible { outline: 2px solid var(--ent-amber); outline-offset: 2px; }
.ent-link:disabled { opacity: 0.5; cursor: default; }
.ent-message { min-height: 1.4em; color: var(--ent-amber); white-space: pre-wrap; }
.ent-message:empty { min-height: 0; }
.ent-problem { color: var(--ent-coral); font-size: 0.85em; }

.ent-button {
  position: relative;
  display: block;
  padding: 0.7em 1.2em 0.7em 1.6em;
  border: 1px solid var(--ent-sand);
  border-radius: 0;
  background: var(--ent-plate);
  color: var(--ent-bone);
  font: 700 1em var(--ent-display);
  letter-spacing: 0.08em;
  text-align: left;
  text-transform: uppercase;
  cursor: pointer;
  clip-path: polygon(0 0, calc(100% - 12px) 0, 100% 12px, 100% 100%, 0 100%);
  transition: transform var(--ent-slide) ease, opacity var(--ent-slide) ease;
}
.ent-button::before {
  content: '';
  position: absolute;
  left: 0.6em;
  top: 50%;
  width: 0;
  height: 0;
  border-style: solid;
  border-width: 0.35em 0 0.35em 0.5em;
  border-color: transparent transparent transparent var(--ent-amber);
  opacity: 0;
  transform: translate(-6px, -50%);
  transition: transform var(--ent-slide) ease, opacity var(--ent-slide) ease;
}
.ent-button:hover::before, .ent-button:focus-visible::before { opacity: 1; transform: translate(0, -50%); }
.ent-button:hover { transform: translateX(4px); }
.ent-button:focus-visible { outline: 2px solid var(--ent-amber); outline-offset: 2px; }
.ent-button-primary { background: var(--ent-amber); border-color: var(--ent-amber); color: var(--ent-sea-deep); }
.ent-button-primary::before { border-left-color: var(--ent-sea-deep); }
.ent-button:disabled { opacity: 0.5; cursor: default; transform: none; }
.ent-button:disabled::before { opacity: 0; }

.ent-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 21;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: clamp(18px, 4vh, 40px) clamp(12px, 3vw, 48px) clamp(10px, 2vh, 24px);
  background: linear-gradient(180deg, rgba(8,37,43,0) 0%, rgba(8,37,43,0.8) 55%);
  color: var(--ent-bone);
  font: 600 clamp(12px, 0.8vw + 8px, 16px) var(--ent-text);
  box-sizing: border-box;
}
.ent-bar-line { display: flex; justify-content: space-between; gap: 12px; text-shadow: 0 1px 6px rgba(8,37,43,0.9); }
.ent-bar-track {
  height: 10px;
  background: rgba(8,37,43,0.7);
  overflow: hidden;
  transform: scaleY(0.6);
  transform-origin: bottom center;
  transition: transform var(--ent-slide) ease;
}
.ent-bar:hover .ent-bar-track, .ent-bar-active .ent-bar-track { transform: scaleY(1); }
.ent-bar-inline {
  position: static;
  padding: 0;
  background: none;
}
.ent-bar-inline .ent-bar-track { transform: none; }
.ent-bar-percent { font-variant-numeric: tabular-nums; }
.ent-bar-check { display: none; margin-right: 6px; color: #9cc08a; }
.ent-bar-done .ent-bar-check { display: inline; }
.ent-bar-note { min-height: 0; color: var(--ent-coral); font-weight: 500; }
.ent-bar-note:empty { display: none; }
.ent-bar-fill {
  position: relative;
  height: 100%;
  width: 100%;
  background: repeating-linear-gradient(100deg, var(--ent-amber) 0 14px, #f0b85a 14px 20px);
  transform: translateX(-100%);
  transition: transform var(--ent-slide) ease;
}
.ent-bar-fill::after {
  content: '';
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 22px;
  background:
    radial-gradient(circle at 100% 50%, rgba(244,239,226,0.85) 0 2px, transparent 7px) 0 0 / 22px 10px repeat-y,
    linear-gradient(90deg, rgba(232,163,61,0), rgba(244,239,226,0.5));
}
.ent-bar-done .ent-bar-fill { background: #9cc08a; }
.ent-bar-done .ent-bar-fill::after { display: none; }
.ent-bar-failed .ent-bar-fill { background: var(--ent-coral); }
.ent-bar-failed .ent-bar-fill::after { display: none; }

.ent-lobby-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border: 1px solid rgba(232,220,192,0.25);
  background: rgba(8,37,43,0.55);
}
.ent-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2em;
  height: 2em;
  border-radius: 50%;
  background: var(--ent-moss);
  color: var(--ent-bone);
  font-weight: 700;
}
.ent-chip {
  padding: 1px 8px;
  border: 1px solid var(--ent-sand);
  color: var(--ent-sand);
  font-size: 0.75em;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}

.ent-panel {
  position: fixed;
  top: 50%;
  left: 50%;
  z-index: 30;
  width: min(560px, 92vw);
  max-height: 86vh;
  overflow-y: auto;
  padding: clamp(16px, 3vw, 28px);
  background: var(--ent-plate);
  border: 1px solid rgba(232,220,192,0.35);
  border-radius: var(--ent-radius);
  color: var(--ent-bone);
  transform: translate(-50%, -50%);
  box-sizing: border-box;
}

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

@media (prefers-reduced-motion: reduce) {
  .ent-fog { animation: none; }
  .ent-root, .ent-poster, .ent-tip, .ent-button, .ent-button::before, .ent-bar-track, .ent-bar-fill, .ent-black {
    transition: none;
  }
  .ent-button:hover { transform: none; }
}
`;

const STYLE_ID = 'entrance-theme-style';

/** Adds the stylesheet once. Calling it again reuses the same element. The returned function removes it. */
export function installEntranceStyles(doc: Document): () => void {
  const existing = doc.getElementById(STYLE_ID);
  const style = existing ?? doc.createElement('style');
  if (existing === null) {
    style.id = STYLE_ID;
    style.textContent = ENTRANCE_CSS;
    (doc.head ?? doc.documentElement).append(style);
  }
  return () => {
    style.remove();
  };
}
