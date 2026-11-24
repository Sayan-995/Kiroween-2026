import type { ActionOutcome } from '@game2/contracts';
import type { Leaderboard } from './leaderboard.js';

export interface MatchOverScreen {
  /**
   * Shows the final screen with the winner line, the board (moved inside it) and a button back to the start screen.
   * `canReopen` shows the button that opens the room for a new game (only the host, or whoever stands in for it, gets it);
   * the other players are told to wait for the host. Cheap to call every frame.
   */
  show(winner: string, canReopen: boolean): void;
  /** Closes the screen (the room was opened for a new game) and gives the board back to the HUD. */
  hide(): void;
  readonly visible: boolean;
  dispose(): void;
}

export interface MatchOverActions {
  /** Leave the room and go back to the start screen. */
  readonly onLeave: () => void;
  /** Ask the room to open again for a new game. */
  readonly onReopen: () => Promise<ActionOutcome>;
}

/** Full screen at the end of the match: who won and the final scores. Text only, never HTML. */
export function createMatchOverScreen(doc: Document, root: HTMLElement, board: Leaderboard, actions: MatchOverActions): MatchOverScreen {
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
  const buttonCss = 'padding:10px 16px;border-radius:6px;border:0;color:#fff;font:600 15px system-ui,sans-serif;cursor:pointer;';
  const reopen = doc.createElement('button');
  reopen.type = 'button';
  reopen.id = 'hud-match-reopen';
  reopen.textContent = 'New game in this room';
  reopen.style.cssText = `${buttonCss}background:#c27a1a;display:none;`;
  const waiting = doc.createElement('div');
  waiting.id = 'hud-match-waiting';
  waiting.textContent = 'Waiting for the host to start a new game in this room…';
  waiting.style.cssText = 'font:500 15px system-ui,sans-serif;color:#cfd8e3;display:none;';
  const problem = doc.createElement('div');
  problem.id = 'hud-match-problem';
  problem.style.cssText = 'font:500 14px system-ui,sans-serif;color:#ff8a8a;min-height:1em;';
  const leave = doc.createElement('button');
  leave.type = 'button';
  leave.id = 'hud-match-leave';
  leave.textContent = 'Back to the start screen';
  leave.style.cssText = `${buttonCss}background:#2f7d4f;`;
  leave.addEventListener('click', () => actions.onLeave());
  const buttons = doc.createElement('div');
  buttons.style.cssText = 'display:flex;gap:12px;justify-content:center;flex-wrap:wrap;';
  buttons.append(reopen, leave);
  const slot = doc.createElement('div');
  panel.append(title, winnerLine, slot, waiting, problem, buttons);
  root.append(panel);
  let visible = false;
  let reopening = false;

  reopen.addEventListener('click', () => {
    if (reopening) return;
    reopening = true;
    reopen.disabled = true;
    problem.textContent = '';
    void actions.onReopen().then((outcome) => {
      reopening = false;
      reopen.disabled = false;
      if (!outcome.ok) problem.textContent = outcome.reason ?? 'The room could not be opened again.';
    });
  });

  return {
    show(winner, canReopen) {
      winnerLine.textContent = winner;
      reopen.style.display = canReopen ? 'inline-block' : 'none';
      waiting.style.display = canReopen ? 'none' : 'block';
      if (visible) return;
      visible = true;
      problem.textContent = '';
      slot.append(board.element);
      panel.style.display = 'flex';
      // The buttons need the pointer back.
      if (doc.pointerLockElement !== null) doc.exitPointerLock();
    },
    hide() {
      if (!visible) return;
      visible = false;
      panel.style.display = 'none';
      // The board goes back to the HUD, where Tab and the death screen show it.
      board.hide();
      root.append(board.element);
    },
    get visible() {
      return visible;
    },
    dispose() {
      panel.remove();
    },
  };
}
