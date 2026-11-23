/**
 * The look of the in-game HUD: worn gold frames with rust spots, dark pine-green plates edged with moss and ivy,
 * and cream lettering. The pictures are inline SVGs in the stylesheet, so nothing is put in the page as markup.
 */

const svgUrl = (svg: string): string => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
const svg = (width: number, height: number, body: string): string => `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ${width} ${height}'>${body}</svg>`;

/** Brown spots from a fixed noise pattern, laid over the gold where it is opaque. */
const RUST_FILTER =
  "<filter id='r'><feTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='3' seed='7' result='n'/>" +
  "<feColorMatrix in='n' type='matrix' values='0 0 0 0 0.22  0 0 0 0 0.12  0 0 0 0 0.04  0 0 0 -2.2 1.25' result='s'/>" +
  "<feComposite in='s' in2='SourceGraphic' operator='in' result='c'/><feMerge><feMergeNode in='SourceGraphic'/><feMergeNode in='c'/></feMerge></filter>";
const DEFS =
  "<defs><linearGradient id='g' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#f0d593'/><stop offset='0.35' stop-color='#c69648'/>" +
  "<stop offset='0.55' stop-color='#8a5e22'/><stop offset='0.8' stop-color='#d4ad62'/><stop offset='1' stop-color='#6b471a'/></linearGradient>" +
  "<radialGradient id='p' cx='0.5' cy='0.4' r='0.6'><stop offset='0' stop-color='#2e5644'/><stop offset='1' stop-color='#0b1a14'/></radialGradient>" +
  "<linearGradient id='q' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stop-color='#21402f'/><stop offset='1' stop-color='#0d1f17'/></linearGradient>" +
  `${RUST_FILTER}</defs>`;
const GOLD = "fill='url(#g)' stroke='#2b1c09' stroke-width='1.5' stroke-linejoin='round' filter='url(#r)'";
const SHINE = "fill='none' stroke='#fbe9b8' stroke-opacity='0.55' stroke-width='1'";

/** An ivy leaf at (x, y), turned by `angle` degrees. */
type Leaf = readonly [x: number, y: number, angle: number, scale?: number];
const leaves = (list: readonly Leaf[]): string =>
  list
    .map(
      ([x, y, angle, scale = 1]) =>
        `<path transform='translate(${x} ${y}) rotate(${angle}) scale(${scale})' d='M0 0 C3 -5 9 -5 12 0 C9 5 3 5 0 0 Z M1 0 L11 0' fill='#55843a' stroke='#1f3c1a' stroke-width='0.8'/>`,
    )
    .join('');
const diamond = (x: number, y: number): string => `<path d='M${x} ${y - 8} L${x + 5} ${y} L${x} ${y + 8} L${x - 5} ${y} Z' ${GOLD}/>`;

/** The player panel, 384 by 112: a mossy plate, two arrow-tipped bar frames, and the round badge over their left ends. */
const PANEL_ART = svg(
  384,
  112,
  DEFS +
    "<path d='M90 16 L120 12 L160 15 L200 11 L240 14 L280 10 L320 13 L352 12 L378 30 L372 40 L382 52 L366 66 L350 84 L300 90 L250 86 L200 92 L150 88 L110 92 L90 88 Z' fill='#10231a' fill-opacity='0.88' stroke='#2a4a24' stroke-width='2.5' stroke-linejoin='round'/>" +
    "<path d='M118 14 Q200 6 282 13 T372 28' fill='none' stroke='#2f5326' stroke-width='1.6'/><path d='M150 90 Q240 96 344 84' fill='none' stroke='#2f5326' stroke-width='1.6'/>" +
    leaves([[150, 13, -20], [228, 10, 12, 0.9], [300, 12, -30], [366, 24, 40], [374, 48, 80], [340, 84, 160], [252, 90, 190, 0.9], [164, 91, 170]]) +
    `<path d='M96 24 H356 L368 37 L356 50 H96 Z' ${GOLD}/><path d='M106 28 H347 L356 37 L347 46 H106 Z' fill='#1a1106'/><path d='M98 25.5 H355' ${SHINE}/>` +
    `<path d='M96 58 H320 L331 69 L320 80 H96 Z' ${GOLD}/><path d='M106 62 H313 L320 69 L313 76 H106 Z' fill='#1a1106'/><path d='M98 59.5 H319' ${SHINE}/>` +
    `<circle cx='56' cy='56' r='53' fill='#2b1c09'/><circle cx='56' cy='56' r='51' ${GOLD}/><circle cx='56' cy='56' r='45' fill='#2a1c0b'/>` +
    "<circle cx='56' cy='56' r='44' fill='url(#p)'/><circle cx='56' cy='56' r='39' fill='none' stroke='#c69648' stroke-opacity='0.5'/>" +
    diamond(56, 6) + diamond(56, 106) + diamond(6, 56) + diamond(106, 56),
);

/** The ammo plate, 200 by 62: a six-sided green plate in a gold frame, with ivy at two corners. */
const AMMO_ART = svg(
  200,
  62,
  DEFS +
    `<path d='M20 4 H178 L196 31 L178 58 H20 L4 31 Z' ${GOLD}/><path d='M24 9 H175 L190 31 L175 53 H24 L11 31 Z' fill='#2b1c09'/>` +
    `<path d='M25 10 H174 L188.5 31 L174 52 H25 L12.5 31 Z' fill='url(#q)'/><path d='M22 5.5 H177' ${SHINE}/>` +
    "<path d='M160 5 Q180 2 192 22' fill='none' stroke='#2f5326' stroke-width='1.4'/><path d='M4 40 Q10 56 34 58' fill='none' stroke='#2f5326' stroke-width='1.4'/>" +
    leaves([[166, 4, -30, 0.9], [180, 6, 20, 0.9], [188, 16, 70, 0.8], [8, 46, 250, 0.8], [14, 54, 200, 0.9], [26, 58, 170, 0.8]]),
);

/** The Settings gear, 48 by 48: a notched gold ring round a green plate, with a solid cream gear. */
const GEAR_ART = svg(
  48,
  48,
  DEFS +
    `<circle cx='24' cy='24' r='23.5' fill='#2b1c09'/><circle cx='24' cy='24' r='22.5' ${GOLD}/>` +
    Array.from({ length: 12 }, (_, k) => `<rect x='23' y='1.5' width='2' height='4' fill='#3a2710' transform='rotate(${k * 30} 24 24)'/>`).join('') +
    "<circle cx='24' cy='24' r='17.5' fill='#2b1c09'/><circle cx='24' cy='24' r='17' fill='url(#p)'/>" +
    "<g fill='#eadfbf' stroke='#2b1c09' stroke-width='0.6'>" +
    Array.from({ length: 8 }, (_, k) => `<rect x='21.4' y='10.5' width='5.2' height='5' rx='1' transform='rotate(${k * 45} 24 24)'/>`).join('') +
    "<circle cx='24' cy='24' r='8.5'/></g><circle cx='24' cy='24' r='3.6' fill='#12261c'/>",
);

/** Softens the art so it sits with the muted colours of the island. */
export const HUD_PALE = 'saturate(0.75) brightness(0.9)';

/** The class on the HUD root while the debug view (F3) is off. Elements with `hud-debug-only` are hidden then. */
export const DEBUG_OFF_CLASS = 'hud-debug-off';
export const DEBUG_ONLY_CLASS = 'hud-debug-only';

const SHADOW = 'drop-shadow(0 3px 5px rgba(0,0,0,0.5))';

export const HUD_CSS = `
.${DEBUG_OFF_CLASS} .${DEBUG_ONLY_CLASS} { display: none !important; }

#hud-player { position: absolute; top: 10px; left: 10px; width: 384px; height: 112px; pointer-events: none; background: ${svgUrl(PANEL_ART)} no-repeat 0 0 / 100% 100%; filter: ${HUD_PALE} ${SHADOW}; }
#hud-player .hud-badge { position: absolute; left: 4px; top: 4px; width: 104px; height: 104px; display: flex; align-items: center; justify-content: center; }
#hud-player .hud-badge img { width: 124px; max-height: none; object-fit: contain; transform: scale(1.25); filter: drop-shadow(0 2px 2px rgba(0,0,0,0.85)); }
#hud-player .hud-badge img.hud-badge-animal { width: 64px; max-height: 64px; transform: none; }
#hud-player .hud-badge-name { max-width: 78px; text-align: center; font: 700 13px/1.1 Georgia, "Times New Roman", serif; color: #efe3c2; text-shadow: 0 1px 2px #000; }
/* The attack meter over the badge's thin inner ring: a gold arc that fills clockwise from the top. */
#hud-player .hud-attack-ring { position: absolute; left: 15px; top: 15px; width: 82px; height: 82px; border-radius: 50%; display: none;
  background: conic-gradient(#e6c37a var(--hud-attack, 0deg), rgba(10,22,16,0.6) 0);
  -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 3.5px), #000 calc(100% - 3px));
  mask: radial-gradient(farthest-side, transparent calc(100% - 3.5px), #000 calc(100% - 3px)); }
#hud-player .hud-attack-ring.hud-attack-ready { background: #f0d593; filter: drop-shadow(0 0 3px rgba(240,213,147,0.9)); animation: hud-attack-glow 1.4s ease-in-out infinite alternate; }
@keyframes hud-attack-glow { from { opacity: 0.75; } to { opacity: 1; } }
/* The bar tracks sit in the dark slots of the frames, so the badge and both bars read as one piece. */
.hud-track { position: absolute; left: 108px; overflow: hidden; background: linear-gradient(180deg, #050d09, #0d1b14); }
.hud-track-health { top: 29px; width: 246px; height: 16px; clip-path: polygon(0 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 0 100%); }
.hud-track-form { top: 63px; width: 210px; height: 12px; clip-path: polygon(0 0, calc(100% - 6px) 0, 100% 50%, calc(100% - 6px) 100%, 0 100%); }
.hud-fill { position: absolute; top: 0; bottom: 0; left: 0; width: 100%; transition: width 0.15s linear; box-shadow: inset 0 -3px 4px rgba(0,0,0,0.35); }
.hud-fill::after { content: ''; position: absolute; left: 0; right: 0; top: 2px; height: 3px; background: rgba(255,255,255,0.35); }
.hud-track-health .hud-fill { background: linear-gradient(180deg, #c8f27a, #7cc93a 45%, #4f9a22 70%, #3c7a1a); }
.hud-track-health .hud-fill.hud-low { background: linear-gradient(180deg, #ffd27a, #e0a028 55%, #b97b12); }
.hud-track-health .hud-fill.hud-critical { background: linear-gradient(180deg, #ff8a70, #d8402a 55%, #a52615); }
.hud-track-health .hud-fill.hud-poisoned { background: linear-gradient(180deg, #d6ff7a, #8fe021 55%, #5a9e0c); animation: hud-venom 1s ease-in-out infinite alternate; }
@keyframes hud-venom { from { filter: brightness(0.85); } to { filter: brightness(1.25); } }
.hud-track-form .hud-fill { background: linear-gradient(180deg, #9ad8ff, #3d9ae8 45%, #2370c4 70%, #1b559a); }
.hud-track-form .hud-fill.hud-refilling { filter: saturate(0.55) brightness(0.8); }
.hud-track-form.hud-form-ready .hud-fill { box-shadow: inset 0 0 6px rgba(190,235,255,0.8); }
.hud-track-form.hud-form-off { opacity: 0.45; }

#hud-ammo { position: absolute; right: 68px; bottom: 14px; width: 200px; height: 62px; pointer-events: none; background: ${svgUrl(AMMO_ART)} no-repeat 0 0 / 100% 100%; filter: ${HUD_PALE} ${SHADOW}; }
#hud-ammo .hud-ammo-count { position: absolute; inset: 0; text-align: center; white-space: nowrap;
  font: 600 30px/62px "Segoe UI", system-ui, sans-serif; color: #efe3c2; letter-spacing: 0.5px; text-shadow: 0 2px 0 #06100c, 0 0 6px rgba(0,0,0,0.85); }
#hud-ammo .hud-ammo-count.hud-empty { color: #ff7a66; }

#hud-gear { position: absolute; right: 14px; bottom: 22px; width: 46px; height: 46px; padding: 0; border: 0; border-radius: 50%; cursor: pointer; pointer-events: auto;
  background: ${svgUrl(GEAR_ART)} no-repeat center / 100% 100%; filter: ${HUD_PALE} ${SHADOW}; transition: transform 0.2s; }
#hud-gear:hover { transform: rotate(30deg); }
#hud-gear:focus-visible { outline: 2px solid #f0d593; outline-offset: 4px; }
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