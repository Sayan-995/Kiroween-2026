import { HUD_PALE } from './hud-theme.js';
import type { BoardRow } from './leaderboard.js';

export interface LiveBoard {
  /** Sets the rows (already ranked) and the local player, who is highlighted. Cheap to call every frame. */
  update(rows: readonly BoardRow[], selfId: string): void;
  /** Shows or hides the whole panel (for example hidden in the lobby). The collapsed choice is kept. */
  setVisible(visible: boolean): void;
  /** Folds the board into the tab on the left edge, or opens it again. */
  toggle(): void;
  readonly collapsed: boolean;
  dispose(): void;
}

/** The board always has this many lines; lines nobody has earned yet read "--". */
const SLOTS = 7;
const SVG_NS = 'http://www.w3.org/2000/svg';
const SERIF = 'Georgia,"Times New Roman",serif';
const GOLD = '#d4ad62';
const CREAM = '#efe3c2';
const PANEL_URL = '/brand/hud-leaderboard-panel.png';
const PANEL_WIDTH = 320;
/** The panel picture's size, and where its seven ruled rows lie in it (picture pixels). */
const ART = { width: 1042, height: 958 } as const;
const ROWS = { left: 76, right: 966, top: 371, bottom: 878 } as const;
/** Widths of the three columns under the painted "#", "Username" and "Kills" heads, in picture pixels. */
const COLUMNS = '167fr 506fr 217fr';

/** Absolute box placed by picture pixels, so it follows the picture at any size. */
const LINE = `display:grid;grid-template-columns:${COLUMNS};align-items:center;min-height:0;`;

const place = (left: number, top: number, width: number, height: number): string =>
  `position:absolute;left:${((left / ART.width) * 100).toFixed(3)}%;top:${((top / ART.height) * 100).toFixed(3)}%;width:${((width / ART.width) * 100).toFixed(3)}%;height:${((height / ART.height) * 100).toFixed(3)}%;`;
function svgIcon(doc: Document, width: number, height: number, viewBox: string, parts: readonly Record<string, string>[]): SVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('aria-hidden', 'true');
  for (const attributes of parts) {
    const shape = doc.createElementNS(SVG_NS, 'path');
    for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, value);
    svg.append(shape);
  }
  return svg;
}

/** The cup, in the title bar and on the folded tab. */
const trophyIcon = (doc: Document, size: number): SVGElement =>
  svgIcon(doc, size, size, '0 0 24 24', [
    { d: 'M7 3h10v6a5 5 0 0 1-10 0zM7 5H3.5c0 4 1.5 6 4 6.5M17 5h3.5c0 4-1.5 6-4 6.5M12 14v4M8 21h8l-1-3H9z', fill: GOLD, stroke: '#2b1c09', 'stroke-width': '1', 'stroke-linejoin': 'round' },
  ]);

const chevron = (doc: Document, points: string): SVGElement =>
  svgIcon(doc, 14, 14, '0 0 16 16', [{ d: points, fill: 'none', stroke: GOLD, 'stroke-width': '2.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]);

/**
 * The always-on leaderboard under the player panel, top left: seven fixed lines, each a player with kills, best first.
 * The painted panel (title, column heads and seven ruled rows) is one picture; the names and kills are text laid over
 * its rows. Clicking the title folds it into a half-circle tab on the left edge; the tab (or the L key, handled by the
 * caller) opens it again. Text only, never HTML.
 */
export function createLiveBoard(doc: Document, root: HTMLElement): LiveBoard {
  const box = doc.createElement('div');
  box.id = 'hud-live-board';
  // Left edge and top follow the player panel above it (10 px in, 122 px down).
  box.style.cssText = `position:absolute;top:150px;left:12px;width:${PANEL_WIDTH}px;aspect-ratio:${ART.width} / ${ART.height};font:700 15px ${SERIF};color:${CREAM};text-shadow:0 1px 2px #000;pointer-events:none;filter:drop-shadow(0 3px 6px rgba(0,0,0,0.45));`;

  const art = doc.createElement('img');
  art.src = PANEL_URL;
  art.alt = '';
  art.draggable = false;
  art.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;';

  // The painted title bar is the fold button.
  const header = doc.createElement('button');
  header.type = 'button';
  header.id = 'hud-live-board-toggle';
  header.title = 'Hide leaderboard (L)';
  header.setAttribute('aria-expanded', 'true');
  header.style.cssText = `${place(56, 150, 900, 120)}z-index:2;padding:0;border:0;background:transparent;cursor:pointer;pointer-events:auto;`;
  // A visible fold control on the right of the title bar, above the picture.
  const fold = doc.createElement('span');
  fold.style.cssText = `${place(834, 182, 58, 56)}z-index:3;display:flex;align-items:center;justify-content:center;border-radius:50%;background:rgba(10,24,17,0.85);border:2px solid #d4ad62;box-shadow:0 0 0 1px #1a1106,0 2px 4px rgba(0,0,0,0.6);pointer-events:none;`;
  fold.append(chevron(doc, 'M10 3l-5 5 5 5'));


  // The seven ruled rows of the picture, as a grid laid exactly over them.
  const body = doc.createElement('div');
  body.style.cssText = `${place(ROWS.left, ROWS.top, ROWS.right - ROWS.left, ROWS.bottom - ROWS.top)}display:grid;grid-template-rows:repeat(${SLOTS},1fr);`;

  // The folded form: a half circle hanging from the left edge of the screen.
  const tab = doc.createElement('button');
  tab.type = 'button';
  tab.id = 'hud-live-board-tab';
  tab.title = 'Show leaderboard (L)';
  tab.style.cssText =
    `position:absolute;top:150px;left:0;width:32px;height:58px;padding:0 4px 0 0;display:none;align-items:center;justify-content:center;cursor:pointer;pointer-events:auto;filter:${HUD_PALE} drop-shadow(0 3px 6px rgba(0,0,0,0.45));` +
    'background:linear-gradient(180deg,rgba(24,48,36,0.94),rgba(10,24,17,0.94));border:2px solid #8a6a2c;border-left:0;border-radius:0 58px 58px 0;box-shadow:inset 0 0 0 1px rgba(251,233,184,0.25);';
  tab.append(trophyIcon(doc, 20));

  box.append(art, body, header, fold);
  root.append(box, tab);

  const slots: { readonly line: HTMLElement; readonly cells: readonly HTMLElement[] }[] = [];
  for (let slot = 0; slot < SLOTS; slot += 1) {
    const line = doc.createElement('div');
    const cells = [0, 1, 2].map((column) => {
      const cell = doc.createElement('div');
      // Every column is centred under its painted head. Long names are cut short.
      cell.style.cssText = `padding:0 ${column === 1 ? 8 : 2}px;text-align:center;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;`;
      line.append(cell);
      return cell;
    });
    body.append(line);
    slots.push({ line, cells });
  }

  let collapsed = false;
  let visible = true;
  let shownKey = '';

  const apply = (): void => {
    box.style.display = visible && !collapsed ? 'block' : 'none';
    tab.style.display = visible && collapsed ? 'flex' : 'none';
    header.setAttribute('aria-expanded', String(!collapsed));
  };
  const toggle = (): void => {
    collapsed = !collapsed;
    apply();
  };
  for (const button of [header, tab]) {
    button.addEventListener('click', () => {
      toggle();
      // Keep the keyboard for the game, not for the button.
      button.blur();
    });
  }
  apply();

  const paint = (rows: readonly BoardRow[], selfId: string): void => {
    slots.forEach(({ line, cells }, index) => {
      const row = rows[index];
      const [rank, name, kills] = cells as [HTMLElement, HTMLElement, HTMLElement];
      rank.textContent = String(index + 1);
      name.textContent = row === undefined ? '--' : row.name;
      kills.textContent = row === undefined ? '--' : String(row.kills);
      // First place sits on a worn gold bar. The local player, when not first, is in green. Empty lines are dimmed.
      if (row !== undefined && index === 0) line.style.cssText = `${LINE}background:linear-gradient(90deg,rgba(112,78,24,0.55),rgba(190,142,52,0.7) 50%,rgba(112,78,24,0.55));color:#fff2cf;`;
      else if (row !== undefined && row.id === selfId) line.style.cssText = `${LINE}background:rgba(143,227,168,0.16);color:#8fe3a8;`;
      else line.style.cssText = `${LINE}${row === undefined ? 'color:rgba(239,227,194,0.5);' : ''}`;
    });
  };
  paint([], '');

  return {
    update(rows, selfId) {
      // Only players with a kill are listed.
      const scorers = rows.filter((row) => row.kills > 0).slice(0, SLOTS);
      const key = `${selfId}|${scorers.map((r) => `${r.id}:${r.name}:${r.kills}`).join(',')}`;
      if (key === shownKey) return;
      shownKey = key;
      paint(scorers, selfId);
    },
    setVisible(next) {
      if (visible === next) return;
      visible = next;
      apply();
    },
    toggle,
    get collapsed() {
      return collapsed;
    },
    dispose() {
      box.remove();
      tab.remove();
    },
  };
}
