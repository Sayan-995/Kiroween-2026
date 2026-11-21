import type { Leaderboard } from './leaderboard.js';

export interface MatchOverScreen {
  /** Shows the final screen with the winner line, the board (moved inside it) and a button back to the start screen. */
  show(winner: string): void;
  readonly visible: boolean;
  dispose(): void;
}

/** Full screen at the end of the match: who won and the final scores. Text only, never HTML. */
export function createMatchOverScreen(doc: Document, root: HTMLElement, board: Leaderboard, onLeave: () => void): MatchOverScreen {
  const panel = doc.createElement('div');
  panel.id = 'hud-match-over';
  panel.style.cssText =
    'position:absolute;inset:0;z-index:15;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:radial-gradient(circle at 50% 40%,rgba(20,40,60,0.88),rgba(5,10,18,0.95));font-family:system-ui,sans-serif;text-align:center;';
  const title = doc.createElement('div');
  title.textContent = 'MATCH OVER';
  title.style.cssText = 'font:700 36px system-ui,sans-serif;letter-spacing:2px;';
  const winnerLine = doc.createElement('div');
  winnerLine.id = 'hud-match-winner';
  winnerLine.style.cssText = 'font:600 20px system-ui,sans-serif;color:#ffd66b;';
  const leave = doc.createElement('button');
  leave.type = 'button';
  leave.id = 'hud-match-leave';
  leave.textContent = 'Back to the start screen';
  leave.style.cssText = 'padding:10px 16px;border-radius:6px;border:0;background:#2f7d4f;color:#fff;font:600 15px system-ui,sans-serif;cursor:pointer;';
  leave.addEventListener('click', () => onLeave());
  const slot = doc.createElement('div');
  panel.append(title, winnerLine, slot, leave);
  root.append(panel);
  let visible = false;

  return {
    show(winner) {
      winnerLine.textContent = winner;
      if (visible) return;
      visible = true;
      slot.append(board.element);
      panel.style.display = 'flex';
      // The button needs the pointer back.
      if (doc.pointerLockElement !== null) doc.exitPointerLock();
    },
    get visible() {
      return visible;
    },
    dispose() {
      panel.remove();
    },
  };
}
