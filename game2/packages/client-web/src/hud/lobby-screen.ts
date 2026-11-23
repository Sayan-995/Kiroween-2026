import type { MatchSession } from '@game2/contracts';
import { secondsLeft } from '../modes/match-phase.js';
import { createIconButton, installEntranceStyles } from '../start/entrance-theme.js';
import { createLoadingBar } from './loading-bar.js';
import type { ProgressView } from './load-progress.js';

export interface LobbyScreenDeps {
  readonly session: MatchSession;
  /** Runs `callback` every `ms` milliseconds until the returned function is called. */
  readonly every: (ms: number, callback: () => void) => () => void;
  /** Copies text to the clipboard. */
  readonly copy: (text: string) => Promise<void>;
  /** The Leave button was pressed: back to Home. */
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
  installEntranceStyles(doc);
  const panel = doc.createElement('div');
  panel.id = 'lobby-screen';
  panel.className = 'ent-root ent-rooms';
  // A translucent plate, so the game loop's view of the spawn shows through.
  const card = doc.createElement('div');
  card.className = 'ent-plate';
  panel.append(card);

  const caption = doc.createElement('div');
  caption.textContent = 'Room code: share it with your friends';
  caption.className = 'ent-label';

  const codeRow = doc.createElement('div');
  codeRow.className = 'ent-row';
  codeRow.style.alignItems = 'center';
  const code = doc.createElement('div');
  code.id = 'lobby-code';
  code.textContent = session.roomId;
  code.style.cssText = 'flex:1;font:700 clamp(28px,6vw,40px) ui-monospace,monospace;letter-spacing:6px;user-select:all;color:var(--ent-amber);';
  const copyButton = doc.createElement('button');
  copyButton.type = 'button';
  copyButton.id = 'lobby-copy';
  copyButton.textContent = 'Copy code';
  copyButton.className = 'ent-button';
  codeRow.append(code, copyButton);

  const countdown = doc.createElement('div');
  countdown.id = 'lobby-countdown';
  countdown.style.cssText = 'font:700 1.5em var(--ent-display);letter-spacing:0.06em;color:var(--ent-amber);';

  // How far the island has loaded. It loads behind this screen (from the start screen on), so the match can start at once.
  const loadBar = createLoadingBar(doc, { id: 'lobby-load', label: 'Loading the island', layout: 'inline' });
  loadBar.element.style.margin = '2px 0 4px';

  const count = doc.createElement('div');
  count.id = 'lobby-count';
  count.className = 'ent-label';

  const list = doc.createElement('ol');
  list.id = 'lobby-players';
  list.style.cssText = 'margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px;max-height:40vh;overflow:auto;';

  const leaveButton = createIconButton(doc, { text: 'Leave', icon: 'back', id: 'lobby-leave', className: 'ent-button-small' });

  const startButton = doc.createElement('button');
  startButton.type = 'button';
  startButton.id = 'lobby-start';
  startButton.textContent = 'Start now';
  startButton.className = 'ent-button ent-button-primary';
  startButton.style.display = 'none';

  const notice = doc.createElement('div');
  notice.id = 'lobby-notice';
  notice.className = 'ent-problem';

  const buttons = doc.createElement('div');
  buttons.className = 'ent-row';
  buttons.style.alignItems = 'center';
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
        item.className = 'ent-lobby-row';
        const mark = doc.createElement('span');
        mark.className = 'ent-mark';
        mark.textContent = Array.from(player.name.trim())[0]?.toUpperCase() ?? '?';
        const name = doc.createElement('span');
        name.textContent = player.name;
        name.style.flex = '1';
        item.append(mark, name);
        const labels = [player.id === view.room?.host ? 'host' : '', player.id === session.selfId ? 'you' : ''].filter((m) => m !== '');
        for (const label of labels) {
          const chip = doc.createElement('span');
          chip.className = 'ent-chip';
          chip.textContent = label;
          item.append(chip);
        }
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
  leaveButton.addEventListener('click', () => {
    leaveButton.disabled = true;
    deps.onLeave();
  });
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
