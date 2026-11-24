import { HUD_PALE } from './hud-theme.js';

export interface RoomChip {
  /** `clock` is the match time left, for example "9:05", or undefined before the match. */
  update(info: { readonly players: number; readonly status: string; readonly clock?: string | undefined }): void;
  dispose(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** A small person icon, so the player count needs no word. */
function personIcon(doc: Document): SVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('aria-hidden', 'true');
  const head = doc.createElementNS(SVG_NS, 'circle');
  head.setAttribute('cx', '8');
  head.setAttribute('cy', '5');
  head.setAttribute('r', '3');
  const body = doc.createElementNS(SVG_NS, 'path');
  body.setAttribute('d', 'M2 15c0-3.3 2.7-6 6-6s6 2.7 6 6z');
  for (const part of [head, body]) part.setAttribute('fill', 'currentColor');
  svg.append(head, body);
  return svg;
}

/**
 * A small panel on the left of the minimap: the match time left, and a person icon with the number of players.
 * The room id is not shown. A connection status shows below only while it is not "connected".
 */
export function createRoomChip(doc: Document, root: HTMLElement): RoomChip {
  const chip = doc.createElement('div');
  chip.id = 'hud-room';
  // The minimap frame is about 172 px wide and sits 6 px from the right edge.
  chip.style.cssText =
    `position:absolute;top:34px;right:184px;display:flex;flex-direction:column;align-items:center;gap:2px;padding:5px 14px;filter:${HUD_PALE} drop-shadow(0 3px 6px rgba(0,0,0,0.45));` +
    'background:linear-gradient(180deg,rgba(24,48,36,0.94),rgba(10,24,17,0.94));border:2px solid #8a6a2c;border-radius:6px;box-shadow:inset 0 0 0 1px rgba(251,233,184,0.25),0 0 0 1px #1a1106;' +
    'font:700 15px Georgia,"Times New Roman",serif;letter-spacing:1px;white-space:nowrap;color:#efe3c2;text-shadow:0 1px 2px #000;pointer-events:none;';
  // Time and player count sit side by side on one row, with a thin gold rule between them.
  const row = doc.createElement('div');
  row.style.cssText = 'display:flex;align-items:center;gap:10px;';
  const rule = doc.createElement('span');
  rule.style.cssText = 'width:1px;height:14px;background:rgba(212,173,98,0.55);';
  const clockLine = doc.createElement('div');
  clockLine.id = 'hud-room-clock';
  const playersLine = doc.createElement('div');
  playersLine.id = 'hud-room-players';
  playersLine.style.cssText = 'display:flex;align-items:center;gap:5px;';
  const count = doc.createElement('span');
  playersLine.append(personIcon(doc), count);
  row.append(clockLine, rule, playersLine);
  const statusLine = doc.createElement('div');
  statusLine.style.cssText = 'font-size:11px;color:#ffcc00;';
  chip.append(row, statusLine);
  root.append(chip);

  let shown = '';
  return {
    update({ players, status, clock }) {
      // Called every frame: only touch the page when something changed.
      const key = `${clock ?? ''}|${players}|${status}`;
      if (key === shown) return;
      shown = key;
      clockLine.textContent = clock ?? '';
      clockLine.style.display = clock === undefined ? 'none' : 'block';
      rule.style.display = clock === undefined ? 'none' : 'block';
      count.textContent = String(players);
      playersLine.setAttribute('aria-label', `${players} ${players === 1 ? 'player' : 'players'}`);
      statusLine.textContent = status === 'connected' ? '' : status;
      statusLine.style.display = status === 'connected' ? 'none' : 'block';
    },
    dispose() {
      chip.remove();
    },
  };
}
