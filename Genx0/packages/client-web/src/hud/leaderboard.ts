import type { MatchPlayerView } from '@game2/contracts';

/** One line of the board. */
export interface BoardRow {
  readonly id: string;
  /** Untrusted text: always set as text. */
  readonly name: string;
  readonly kills: number;
  readonly deaths: number;
}

/**
 * Most kills first; on equal kills fewer deaths first; then by name, then id, so every screen shows the same order.
 */
export function rankRows(players: readonly Pick<MatchPlayerView, 'id' | 'name' | 'kills' | 'deaths'>[]): BoardRow[] {
  return players
    .map((p) => ({ id: p.id, name: p.name, kills: p.kills, deaths: p.deaths }))
    .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The players who share first place (one name normally, several on a tie). Empty when nobody is in the room. */
export function leaders(rows: readonly BoardRow[]): BoardRow[] {
  const top = rows[0];
  if (top === undefined) return [];
  return rows.filter((row) => row.kills === top.kills && row.deaths === top.deaths);
}

/** Where the board is shown: held open with Tab, under the "eliminated" text, or on the final screen. */
export type BoardPlace = 'tab' | 'death' | 'final';

export interface Leaderboard {
  /** Shows the board at `place` with these rows; `selfId` is highlighted. Cheap to call every frame. */
  show(place: BoardPlace, rows: readonly BoardRow[], selfId: string): void;
  hide(): void;
  readonly visible: boolean;
  /** The element, so the final screen can put it inside its own panel. */
  readonly element: HTMLElement;
  dispose(): void;
}

const PLACE_CSS: Readonly<Record<BoardPlace, string>> = {
  tab: 'position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);z-index:12;',
  death: 'position:absolute;top:calc(50% + 70px);left:50%;transform:translateX(-50%);z-index:12;',
  final: 'position:relative;',
};

/** The table of kills and deaths. Text only, never HTML. */
export function createLeaderboard(doc: Document, root: HTMLElement): Leaderboard {
  const box = doc.createElement('div');
  box.id = 'hud-leaderboard';
  const baseCss = 'min-width:300px;max-height:60vh;overflow-y:auto;padding:10px 14px;background:rgba(5,10,18,0.82);border:1px solid rgba(255,255,255,0.15);border-radius:6px;font:600 14px system-ui,sans-serif;color:#fff;';
  box.style.cssText = `${baseCss}display:none;`;
  const heading = doc.createElement('div');
  heading.textContent = 'LEADERBOARD';
  heading.style.cssText = 'font:700 13px system-ui,sans-serif;letter-spacing:2px;color:#ffd66b;margin-bottom:6px;text-align:center;';
  const table = doc.createElement('table');
  table.style.cssText = 'width:100%;border-collapse:collapse;';
  const head = doc.createElement('tr');
  for (const [text, align] of [['#', 'left'], ['Player', 'left'], ['Kills', 'right'], ['Deaths', 'right']] as const) {
    const cell = doc.createElement('th');
    cell.textContent = text;
    cell.style.cssText = `text-align:${align};padding:3px 6px;color:#9bb;font:600 12px system-ui,sans-serif;border-bottom:1px solid rgba(255,255,255,0.15);`;
    head.append(cell);
  }
  const body = doc.createElement('tbody');
  table.append(head, body);
  box.append(heading, table);
  root.append(box);

  let shownKey = '';
  let place: BoardPlace | undefined;

  const render = (rows: readonly BoardRow[], selfId: string): void => {
    const key = `${selfId}|${rows.map((r) => `${r.id}:${r.name}:${r.kills}:${r.deaths}`).join(',')}`;
    if (key === shownKey) return;
    shownKey = key;
    body.replaceChildren(
      ...rows.map((row, index) => {
        const line = doc.createElement('tr');
        if (row.id === selfId) line.style.cssText = 'background:rgba(143,227,168,0.16);color:#8fe3a8;';
        const values = [String(index + 1), row.name, String(row.kills), String(row.deaths)];
        values.forEach((value, column) => {
          const cell = doc.createElement('td');
          cell.textContent = value;
          cell.style.cssText = `padding:3px 6px;text-align:${column >= 2 ? 'right' : 'left'};`;
          line.append(cell);
        });
        return line;
      }),
    );
  };

  return {
    show(next, rows, selfId) {
      render(rows, selfId);
      if (place !== next) {
        place = next;
        box.style.cssText = `${baseCss}${PLACE_CSS[next]}display:block;`;
      }
    },
    hide() {
      if (place === undefined) return;
      place = undefined;
      box.style.display = 'none';
    },
    get visible() {
      return place !== undefined;
    },
    element: box,
    dispose() {
      box.remove();
    },
  };
}
