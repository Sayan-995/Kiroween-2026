/**
 * The look of the in-game HUD: dark pine plates edged in gold, cream lettering, and small pine trees as decoration.
 * Every picture here is an inline SVG in the stylesheet, so nothing is put in the page as markup.
 */

const PINE_PATH = 'M12 0 L17 8 H14.5 L19.5 15 H16 L22 24 H13.2 V30 H10.8 V24 H2 L8 15 H4.5 L9.5 8 H7 Z';

/** A pine at (x, y), `scale` times 24 by 30 units. */
type Pine = readonly [x: number, y: number, scale: number];

const svgUrl = (svg: string): string => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

function pinesSvg(width: number, height: number, pines: readonly Pine[]): string {
  const trees = pines.map(([x, y, scale]) => `<path transform='translate(${x} ${y}) scale(${scale})' d='${PINE_PATH}'/>`).join('');
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${width} ${height}'><g fill='#1f4a35' stroke='#0c2219' stroke-width='0.7'>${trees}</g></svg>`;
}

const PLAYER_PINES = pinesSvg(120, 70, [
  [0, 10, 1.1],
  [14, 0, 1.3],
  [84, 20, 0.85],
  [98, 26, 0.7],
]);

const PLAYER_BACKING =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 290 52' preserveAspectRatio='none'>" +
  "<path d='M0 10 Q40 2 90 6 L270 4 L290 14 L276 26 L288 36 L250 48 L60 46 Q20 50 0 40 Z' fill='rgba(16,36,31,0.84)' stroke='rgba(227,184,102,0.6)' stroke-width='1'/>" +
  "<g fill='#1f4a35'><path d='M232 48 l6 -14 l6 14z'/><path d='M246 48 l5 -11 l5 11z'/><path d='M258 46 l4 -9 l4 9z'/></g></svg>";

const AMMO_PLATE =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 230 84'>" +
  `<g fill='#1f4a35' stroke='#0c2219' stroke-width='0.7'><path transform='translate(18 2) scale(1.42 1.53)' d='${PINE_PATH}'/><path transform='translate(0 18) scale(1.17 1.27)' d='${PINE_PATH}'/></g>` +
  "<path d='M40 30 L60 22 L100 26 L140 18 L190 22 L222 16 L216 36 L228 52 L210 70 L160 66 L110 74 L64 70 L46 62 L52 48 Z' fill='rgba(16,36,31,0.9)' stroke='#e9dcb8' stroke-width='2.4' stroke-linejoin='round'/>" +
  "<path d='M48 34 L62 28 L100 31 L140 24 L190 27 L214 23 L209 37 L219 51 L205 64 L160 61 L110 68 L66 64 L54 58 L58 47 Z' fill='none' stroke='rgba(227,184,102,0.35)' stroke-width='1'/></svg>";

const GEAR_ICON =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='none' stroke='#f6d68a' stroke-width='1.8' stroke-linejoin='round' " +
  "d='M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7zM12 2.5l1.6 2.6l3-.6l.6 3l2.6 1.6l-1.4 2.9l1.4 2.9l-2.6 1.6l-.6 3l-3-.6L12 21.5l-1.6-2.6l-3 .6l-.6-3l-2.6-1.6l1.4-2.9l-1.4-2.9l2.6-1.6l.6-3l3 .6z'/></svg>";

const GEAR_PINES = pinesSvg(40, 46, [
  [0, 8, 1.08],
  [16, 16, 0.84],
]);

/** The class on the HUD root while the debug view (F3) is off. Elements with `hud-debug-only` are hidden then. */
export const DEBUG_OFF_CLASS = 'hud-debug-off';
export const DEBUG_ONLY_CLASS = 'hud-debug-only';

const RING = '0 0 0 3px #b8862e, 0 0 0 5px #f6d68a, 0 0 0 7px #b8862e, 0 4px 10px rgba(0,0,0,0.5)';
const ROUND_PLATE = 'radial-gradient(circle at 50% 40%, #234a3b, #081410 75%)';

export const HUD_CSS = `
.${DEBUG_OFF_CLASS} .${DEBUG_ONLY_CLASS} { display: none !important; }

#hud-player { position: absolute; top: 14px; left: 14px; width: 330px; height: 96px; pointer-events: none; }
#hud-player .hud-player-pines { position: absolute; left: -6px; top: -4px; width: 120px; height: 70px; background: ${svgUrl(PLAYER_PINES)} no-repeat center / contain; }
#hud-player .hud-player-backing { position: absolute; left: 34px; top: 22px; width: 290px; height: 52px; background: ${svgUrl(PLAYER_BACKING)} no-repeat center / 100% 100%; }
#hud-player .hud-badge { position: absolute; left: 0; top: 8px; width: 80px; height: 80px; border-radius: 50%; background: ${ROUND_PLATE}; box-shadow: ${RING};
  display: flex; align-items: center; justify-content: center; overflow: hidden; }
#hud-player .hud-badge::before { content: ''; position: absolute; inset: 6px; border-radius: 50%; border: 1px solid rgba(227,184,102,0.45); }
#hud-player .hud-badge img { position: relative; max-width: 64px; max-height: 40px; object-fit: contain; filter: drop-shadow(0 1px 1px rgba(0,0,0,0.7)); }
#hud-player .hud-badge img.hud-badge-animal { max-width: 52px; max-height: 52px; }
#hud-player .hud-badge-name { position: relative; max-width: 66px; text-align: center; font: 700 12px/1.1 Georgia, "Times New Roman", serif; color: #f1e6c8; text-shadow: 0 1px 2px #000; }
#hud-player .hud-bars { position: absolute; left: 92px; top: 32px; display: flex; flex-direction: column; gap: 7px; }
.hud-bar { position: relative; height: 14px; clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%); background: linear-gradient(90deg, #b8862e, #f6d68a, #b8862e); }
.hud-bar.hud-bar-health { width: 196px; }
.hud-bar.hud-bar-form { width: 168px; margin-left: -6px; }
.hud-bar .hud-bar-track { position: absolute; inset: 2px; clip-path: polygon(7px 0, 100% 0, calc(100% - 7px) 100%, 0 100%); background: #08140f; overflow: hidden; }
.hud-bar .hud-bar-fill { position: absolute; top: 0; bottom: 0; left: 0; width: 100%; transition: width 0.15s linear; }
.hud-bar .hud-bar-fill::after { content: ''; position: absolute; left: 0; right: 0; top: 1px; height: 3px; background: rgba(255,255,255,0.35); }
.hud-bar-health .hud-bar-fill { background: linear-gradient(180deg, #a7e36a, #5fb331 55%, #3f8a22); }
.hud-bar-health .hud-bar-fill.hud-low { background: linear-gradient(180deg, #ffd27a, #e0a028 55%, #b97b12); }
.hud-bar-health .hud-bar-fill.hud-critical { background: linear-gradient(180deg, #ff8a70, #d8402a 55%, #a52615); }
.hud-bar-health .hud-bar-fill.hud-poisoned { background: linear-gradient(180deg, #d6ff7a, #8fe021 55%, #5a9e0c); animation: hud-venom 1s ease-in-out infinite alternate; }
@keyframes hud-venom { from { filter: brightness(0.85); } to { filter: brightness(1.25); } }
.hud-bar-form .hud-bar-fill { background: linear-gradient(180deg, #7fd0ff, #2f8fe0 55%, #1d63b3); }
.hud-bar-form .hud-bar-fill.hud-refilling { filter: saturate(0.55) brightness(0.8); }
.hud-bar-form.hud-form-ready { filter: drop-shadow(0 0 4px rgba(127,208,255,0.75)); }
.hud-bar-form.hud-form-off { opacity: 0.45; }

#hud-ammo { position: absolute; right: 112px; bottom: 22px; width: 230px; height: 84px; pointer-events: none; background: ${svgUrl(AMMO_PLATE)} no-repeat center / 100% 100%; }
#hud-ammo .hud-ammo-count { position: absolute; left: 62px; right: 10px; top: 24px; text-align: center; white-space: nowrap;
  font: 700 40px/1 "Ink Free", "Segoe Print", "Comic Sans MS", cursive; color: #f1e6c8; letter-spacing: 1px; text-shadow: 0 2px 0 #06100c, 0 0 6px rgba(0,0,0,0.6); }
#hud-ammo .hud-ammo-count.hud-empty { color: #ff7a66; }
#hud-ammo .hud-ammo-status { position: absolute; left: 50px; right: 0; bottom: 88px; text-align: center; font: 700 13px/1 Georgia, "Times New Roman", serif; letter-spacing: 1.5px; color: #f1e6c8; text-shadow: 0 1px 2px #000, 0 0 4px #000; }
#hud-ammo .hud-ammo-reload { position: absolute; left: 82px; right: 26px; bottom: 16px; height: 4px; background: rgba(8,20,15,0.9); border: 1px solid rgba(227,184,102,0.6); }
#hud-ammo .hud-ammo-reload > div { height: 100%; width: 0; background: linear-gradient(90deg, #b8862e, #f6d68a); }

#hud-gear { position: absolute; right: 22px; bottom: 26px; width: 62px; height: 62px; padding: 0; border: 0; border-radius: 50%; cursor: pointer; pointer-events: auto;
  background: ${svgUrl(GEAR_ICON)} no-repeat center / 34px 34px, ${ROUND_PLATE}; box-shadow: ${RING}; transition: transform 0.15s, filter 0.15s; }
#hud-gear:hover { transform: rotate(30deg); filter: brightness(1.15); }
#hud-gear:focus-visible { outline: 2px solid #f6d68a; outline-offset: 6px; }
#hud-gear-pines { position: absolute; right: 74px; bottom: 20px; width: 40px; height: 46px; pointer-events: none; background: ${svgUrl(GEAR_PINES)} no-repeat center / contain; }

#hud-keys { position: absolute; left: 14px; bottom: 12px; font: 12px/1.4 system-ui, sans-serif; color: #f1e6c8; opacity: 0.85; text-shadow: 0 1px 2px #000; pointer-events: none; }
`;

const STYLE_ID = 'hud-theme-style';

/** Adds the HUD stylesheet once per document, with the current text. The returned function removes it. */
export function installHudStyles(doc: Document): () => void {
  const existing = doc.getElementById(STYLE_ID);
  const style = existing ?? doc.createElement('style');
  if (style.textContent !== HUD_CSS) style.textContent = HUD_CSS;
  if (existing === null) {
    style.id = STYLE_ID;
    (doc.head ?? doc.documentElement).append(style);
  }
  return () => {
    style.remove();
  };
}