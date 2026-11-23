/**
 * The look of the in-game HUD: round pine-green badges ringed in gold, gold-edged bars and cream lettering.
 * The gear picture is an inline SVG in the stylesheet, so nothing is put in the page as markup.
 */

const svgUrl = (svg: string): string => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

const GEAR_ICON =
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='none' stroke='#f6d68a' stroke-width='1.8' stroke-linejoin='round' " +
  "d='M12 8.5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7zM12 2.5l1.6 2.6l3-.6l.6 3l2.6 1.6l-1.4 2.9l1.4 2.9l-2.6 1.6l-.6 3l-3-.6L12 21.5l-1.6-2.6l-3 .6l-.6-3l-2.6-1.6l1.4-2.9l-1.4-2.9l2.6-1.6l.6-3l3 .6z'/></svg>";


/** Softens the gold and green art so it sits with the muted colours of the island. */
export const HUD_PALE = 'saturate(0.7) brightness(0.86)';

/** The class on the HUD root while the debug view (F3) is off. Elements with `hud-debug-only` are hidden then. */
export const DEBUG_OFF_CLASS = 'hud-debug-off';
export const DEBUG_ONLY_CLASS = 'hud-debug-only';

const RING = '0 0 0 3px #b8862e, 0 0 0 5px #f6d68a, 0 0 0 7px #b8862e, 0 4px 10px rgba(0,0,0,0.5)';
const SMALL_RING = '0 0 0 2px #b8862e, 0 0 0 3px #f6d68a, 0 0 0 5px #b8862e, 0 3px 8px rgba(0,0,0,0.5)';
const ROUND_PLATE = 'radial-gradient(circle at 50% 40%, #234a3b, #081410 75%)';

export const HUD_CSS = `
.${DEBUG_OFF_CLASS} .${DEBUG_ONLY_CLASS} { display: none !important; }

#hud-player { position: absolute; top: 12px; left: 12px; width: 360px; height: 104px; pointer-events: none; filter: ${HUD_PALE}; }
#hud-player .hud-badge { position: absolute; left: 4px; top: 4px; z-index: 1; width: 96px; height: 96px; border-radius: 50%; background: ${ROUND_PLATE}; box-shadow: ${RING};
  display: flex; align-items: center; justify-content: center; overflow: hidden; }
#hud-player .hud-badge::before { content: ''; position: absolute; inset: 6px; border-radius: 50%; border: 1px solid rgba(227,184,102,0.45); }
#hud-player .hud-badge img { position: relative; width: 92px; max-height: 64px; object-fit: contain; transform: scale(1.25); filter: drop-shadow(0 1px 2px rgba(0,0,0,0.8)); }
#hud-player .hud-badge img.hud-badge-animal { width: 64px; max-height: 64px; transform: none; }
#hud-player .hud-badge-name { position: relative; max-width: 78px; text-align: center; font: 700 13px/1.1 Georgia, "Times New Roman", serif; color: #f1e6c8; text-shadow: 0 1px 2px #000; }
/* The bars start under the badge, so they come out of it as one piece. */
#hud-player .hud-bars { position: absolute; left: 52px; top: 26px; display: flex; flex-direction: column; gap: 8px; filter: drop-shadow(0 2px 3px rgba(0,0,0,0.55)); }
.hud-bar { position: relative; height: 22px; clip-path: polygon(0 0, 100% 0, calc(100% - 11px) 100%, 0 100%); background: linear-gradient(180deg, #f6d68a, #b8862e 55%, #e3b866); }
.hud-bar.hud-bar-health { width: 290px; }
.hud-bar.hud-bar-form { width: 250px; height: 18px; }
.hud-bar .hud-bar-track { position: absolute; top: 3px; bottom: 3px; left: 46px; right: 9px; clip-path: polygon(0 0, 100% 0, calc(100% - 9px) 100%, 0 100%); background: #08140f; overflow: hidden; }
.hud-bar .hud-bar-fill { position: absolute; top: 0; bottom: 0; left: 0; width: 100%; transition: width 0.15s linear; }
.hud-bar .hud-bar-fill::after { content: ''; position: absolute; left: 0; right: 0; top: 1px; height: 4px; background: rgba(255,255,255,0.35); }
.hud-bar-health .hud-bar-fill { background: linear-gradient(180deg, #a7e36a, #5fb331 55%, #3f8a22); }
.hud-bar-health .hud-bar-fill.hud-low { background: linear-gradient(180deg, #ffd27a, #e0a028 55%, #b97b12); }
.hud-bar-health .hud-bar-fill.hud-critical { background: linear-gradient(180deg, #ff8a70, #d8402a 55%, #a52615); }
.hud-bar-health .hud-bar-fill.hud-poisoned { background: linear-gradient(180deg, #d6ff7a, #8fe021 55%, #5a9e0c); animation: hud-venom 1s ease-in-out infinite alternate; }
@keyframes hud-venom { from { filter: brightness(0.85); } to { filter: brightness(1.25); } }
.hud-bar-form .hud-bar-fill { background: linear-gradient(180deg, #7fd0ff, #2f8fe0 55%, #1d63b3); }
.hud-bar-form .hud-bar-fill.hud-refilling { filter: saturate(0.55) brightness(0.8); }
.hud-bar-form.hud-form-ready .hud-bar-fill { box-shadow: inset 0 0 6px rgba(190,235,255,0.8); }
.hud-bar-form.hud-form-off { opacity: 0.45; }

#hud-ammo { position: absolute; right: 74px; bottom: 16px; width: 200px; height: 56px; pointer-events: none; }
#hud-ammo .hud-ammo-count { position: absolute; left: 0; right: 0; bottom: 8px; text-align: right; white-space: nowrap;
  font: 700 40px/1 "Ink Free", "Segoe Print", "Comic Sans MS", cursive; color: #ddd3b8; letter-spacing: 1px; text-shadow: 0 2px 0 #06100c, 0 0 6px rgba(0,0,0,0.85), 0 0 2px #000; }
#hud-ammo .hud-ammo-count.hud-empty { color: #ff7a66; }
#hud-ammo .hud-ammo-status { position: absolute; left: 0; right: 0; bottom: 56px; text-align: right; font: 700 13px/1 Georgia, "Times New Roman", serif; letter-spacing: 1.5px; color: #f1e6c8; text-shadow: 0 1px 2px #000, 0 0 4px #000; }
#hud-ammo .hud-ammo-reload { position: absolute; right: 0; width: 140px; bottom: 2px; height: 4px; background: rgba(8,20,15,0.9); border: 1px solid rgba(227,184,102,0.6); }
#hud-ammo .hud-ammo-reload > div { height: 100%; width: 0; background: linear-gradient(90deg, #b8862e, #f6d68a); }

#hud-gear { position: absolute; right: 18px; bottom: 20px; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; cursor: pointer; pointer-events: auto;
  background: ${svgUrl(GEAR_ICON)} no-repeat center / 22px 22px, ${ROUND_PLATE}; box-shadow: ${SMALL_RING}; filter: ${HUD_PALE}; transition: transform 0.15s, filter 0.15s; }
#hud-gear:hover { transform: rotate(30deg); filter: saturate(0.8) brightness(1); }
#hud-gear:focus-visible { outline: 2px solid #f6d68a; outline-offset: 5px; }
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