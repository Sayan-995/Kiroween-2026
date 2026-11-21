import type { MatchSession } from '@game2/contracts';
import { secondsLeft } from '../modes/match-phase.js';
import { createLoadingBar } from './loading-bar.js';
import type { ProgressView } from './load-progress.js';

export interface LobbyScreenDeps {
  readonly session: MatchSession;
  /** Runs `callback` every `ms` milliseconds until the returned function is called. */
  readonly every: (ms: number, callback: () => void) => () => void;
  /** Copies text to the clipboard. */
  readonly copy: (text: string) => Promise<void>;
  /** The Leave button was pressed. */
  readonly onLeave: () => void;
}

export interface LobbyScreen extends ProgressView {
  /** The island has loaded; the screen stops saying "Loading". */
  setLoaded(): void;
  hide(): void;
  readonly visible: boolean;
  dispose(): void;
}

const REDRAW_MS = 250;
/** Seconds the host's start leaves before the match begins (the rules' `START_DELAY_MS`). */
const START_DELAY_S = 3;

/**
 * The waiting room: the room code to share, who has joined, and the seconds until the match starts. It only reads the
 * match session. Every name is set as text, never as HTML.
 */
export function createLobbyScreen(doc: Document, deps: LobbyScreenDeps): LobbyScreen {
  const { session } = deps;
  const panel = doc.createElement('div');
  panel.id = 'lobby-screen';
  panel.style.cssText =
    'position:fixed;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 40%,rgba(20,40,60,0.9),rgba(5,10,18,0.96));color:#fff;font:15px system-ui,sans-serif;';
  const card = doc.createElement('div');
  card.style.cssText = 'width:min(460px,92vw);padding:28px;border-radius:10px;background:rgba(0,0,0,0.45);box-shadow:0 8px 32px rgba(0,0,0,0.5);display:flex;flex-direction:column;gap:12px;';
  panel.append(card);

  const caption = doc.createElement('div');
  caption.textContent = 'Room code: share it with your friends';
  caption.style.cssText = 'color:#9bb;font:600 13px system-ui,sans-serif;';

  const codeRow = doc.createElement('div');
  codeRow.style.cssText = 'display:flex;align-items:center;gap:12px;';
  const code = doc.createElement('div');
  code.id = 'lobby-code';
  code.textContent = session.roomId;
  code.style.cssText = 'font:700 40px ui-monospace,monospace;letter-spacing:6px;user-select:all;';
  const copyButton = doc.createElement('button');
  copyButton.type = 'button';
  copyButton.id = 'lobby-copy';
  copyButton.textContent = 'Copy code';
  copyButton.style.cssText = 'padding:8px 12px;border-radius:6px;border:0;background:#2f5f9d;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer;';
  codeRow.append(code, copyButton);

  const countdown = doc.createElement('div');
  countdown.id = 'lobby-countdown';
  countdown.style.cssText = 'font:700 22px system-ui,sans-serif;color:#ffd66b;';

  // How far the island has loaded. It loads behind this screen (from the start screen on), so the match can start at once.
  const loadBar = createLoadingBar(doc, { id: 'lobby-load', label: 'Loading the island' });
  loadBar.element.style.margin = '2px 0 4px';

  const count = doc.createElement('div');
  count.id = 'lobby-count';
  count.style.cssText = 'color:#9bb;font:600 13px system-ui,sans-serif;';

  const list = doc.createElement('ol');
  list.id = 'lobby-players';
  list.style.cssText = 'margin:0;padding-left:22px;max-height:40vh;overflow:auto;line-height:1.7;';

  const leaveButton = doc.createElement('button');
  leaveButton.type = 'button';
  leaveButton.id = 'lobby-leave';
  leaveButton.textContent = 'Leave';
  leaveButton.style.cssText = 'align-self:flex-start;padding:8px 14px;border-radius:6px;border:0;background:#6b2f2f;color:#fff;font:600 14px system-ui,sans-serif;cursor:pointer;';

  const startButton = doc.createElement('button');
  startButton.type = 'button';
  startButton.id = 'lobby-start';
  startButton.textContent = 'Start now';
  startButton.style.cssText = 'display:none;align-self:flex-start;padding:10px 18px;border-radius:6px;border:0;background:#2f8f4f;color:#fff;font:700 15px system-ui,sans-serif;cursor:pointer;';

  const notice = doc.createElement('div');
  notice.id = 'lobby-notice';
  notice.style.cssText = 'color:#f19b9b;font:600 13px system-ui,sans-serif;';

  const buttons = doc.createElement('div');
  buttons.style.cssText = 'display:flex;gap:12px;align-items:center;';
  buttons.append(leaveButton, startButton);

  card.append(caption, codeRow, countdown, loadBar.element, count, list, notice, buttons);
  doc.body.append(panel);

  let loaded = false;
  let failed = false;
  let visible = true;
  let listKey = '';
  let startRequested = false;

  const showReady = (): void => loadBar.setDone('Island loaded, ready to drop');

  const hideNow = (): void => {
    visible = false;
    panel.style.display = 'none';
  };

  const drawPlayers = (): void => {
    const view = session.view();
    const players = [...view.players].sort((a, b) => a.order - b.order);
    const key = players.map((p) => `${p.id}:${p.name}`).join('|');
    count.textContent = `${players.length} / ${session.rules.maxPlayers} players`;
    if (key === listKey) return;
    listKey = key;
    list.replaceChildren(
      ...players.map((player) => {
        const item = doc.createElement('li');
        const marks = [player.id === view.room?.host ? 'host' : '', player.id === session.selfId ? 'you' : ''].filter((m) => m !== '');
        item.textContent = marks.length > 0 ? `${player.name}  (${marks.join(', ')})` : player.name;
        if (player.id === session.selfId) item.style.color = '#8fe3a8';
        return item;
      }),
    );
  };

  const drawCountdown = (): void => {
    const left = secondsLeft(session.view(), session.serverNow());
    if (left === undefined) countdown.textContent = 'Starting in …';
    else if (left > 0) countdown.textContent = `Starting in ${left} s`;
    else if (failed) countdown.textContent = 'The match has started';
    else countdown.textContent = loaded ? 'Starting…' : 'Loading the island…';
  };

  // Only the host sees the button, and only until the start is near enough that pressing would change nothing.
  const drawStart = (): void => {
    const view = session.view();
    const left = secondsLeft(view, session.serverNow());
    const isHost = view.room !== undefined && view.room.host === session.selfId;
    startButton.style.display = isHost && left !== undefined && left > START_DELAY_S ? 'block' : 'none';
    startButton.disabled = startRequested;
  };

  const draw = (): void => {
    if (!visible) return;
    // Leave on this screen's own timer at the start, not on the next game frame, so every screen closes at the same
    // moment even when a page draws slowly or sits in the background. Match mode unlocks the controls on its next step.
    if (loaded && secondsLeft(session.view(), session.serverNow()) === 0) {
      hideNow();
      return;
    }
    drawPlayers();
    drawCountdown();
    drawStart();
  };

  const stopTimer = deps.every(REDRAW_MS, draw);
  const stopView = session.onView(draw);

  copyButton.addEventListener('click', () => {
    deps.copy(session.roomId).then(
      () => {
        copyButton.textContent = 'Copied';
      },
      () => {
        // No clipboard access (for example a page opened over plain http from another PC): select the code instead.
        const range = doc.createRange();
        range.selectNodeContents(code);
        const selection = doc.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        copyButton.textContent = 'Press Ctrl+C';
      },
    );
  });
  leaveButton.addEventListener('click', () => deps.onLeave());
  startButton.addEventListener('click', () => {
    startRequested = true;
    notice.textContent = '';
    draw();
    void session.requestStart().then((outcome) => {
      if (!outcome.ok) notice.textContent = outcome.reason ?? 'The match could not be started.';
      startRequested = false;
      draw();
    });
  });

  draw();

  return {
    setLoaded() {
      loaded = true;
      if (!failed) showReady();
      draw();
    },
    setProgress(progress, stage) {
      if (loaded || failed) return;
      if (progress >= 1) showReady();
      else loadBar.setProgress(progress, stage);
    },
    setLoadFailed() {
      failed = true;
      loadBar.setFailed('The island could not be loaded. Reload the page to try again.');
    },
    hide: hideNow,
    get visible() {
      return visible;
    },
    dispose() {
      stopTimer();
      stopView();
      loadBar.dispose();
      panel.remove();
    },
  };
}
