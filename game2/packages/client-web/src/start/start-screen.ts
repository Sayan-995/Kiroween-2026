import { DISPLAY_NAME_PATTERN } from '@game2/match-app';
import { createLoadingBar } from '../hud/loading-bar.js';
import type { LoadingBar } from '../hud/loading-bar.js';
import type { ProgressView } from '../hud/load-progress.js';
import { GAME_TITLE, THEME, installEntranceStyles, tipAt } from './entrance-theme.js';
import { ROOM_CODE_LENGTH, ROOM_CODE_PATTERN, normalizeRoomCode } from './room-code.js';

export type StartChoice = { readonly kind: 'offline' } | { readonly kind: 'create'; readonly name: string } | { readonly kind: 'join'; readonly code: string; readonly name: string };

/** The screens of the entrance shell, one at a time. Settings and Credits are panels over `home`, not screens. */
export type EntranceScreen = 'loading' | 'home' | 'rooms';

/** Runs `callback` after `ms` milliseconds and returns a function that cancels it. Injected so tests can drive time. */
export type Schedule = (ms: number, callback: () => void) => () => void;

/** The handles the entrance uses to open the Settings and Credits panels (they come from the game through `onPanels`). */
export interface EntrancePanelHandles {
  open(which: 'settings' | 'credits'): void;
}

export interface StartScreenOptions {
  /** Name to put in the field, for example the one remembered from last time. */
  readonly name: string;
  /** Code to put in the field, for example from `?room=` in the address. */
  readonly code: string;
  /** The visitor asked for less motion: screens change without waiting for a fade. Default: false. */
  readonly reducedMotion?: boolean;
  /** Opens Settings and Credits from Home. Default: none. */
  readonly panels?: EntrancePanelHandles;
  /** Timers for the tip rotation and the fades. Default: the page's `setTimeout`. */
  readonly schedule?: Schedule;
  /** The element that holds the in-game buttons. It gets the `entrance-active` class (the game removes it when the mode is chosen). */
  readonly hudRoot?: HTMLElement;
}

/** The start screen also shows how far the island has loaded, since it loads from the moment the page opens. */
export interface StartScreen extends ProgressView {
  /** Resolves when the player presses a button with valid input. */
  choose(): Promise<StartChoice>;
  /** While busy the buttons are disabled and `text` is shown (for example "Joining…"). */
  setBusy(busy: boolean, text?: string): void;
  /** Shows a problem, for example a refusal from the server. */
  showMessage(text: string): void;
  /** The island is drawn on the canvas: the poster fades out and is removed. Safe to call twice. */
  backdropReady(): void;
  /** Fades the screen to black (200 ms) when a mode that will start has been chosen. Safe to call twice. */
  raiseDip(): void;
  /** Fades the black away (200 ms) and removes it. Call it on the first real frame. Works after `dispose`. */
  lowerDip(): void;
  dispose(): void;
}

/** How long the full bar shows its done state before Home takes over. */
export const DONE_HOLD_MS = 400;
/** How often the tip line changes. */
export const TIP_INTERVAL_MS = 5000;
/** The fade between screens; it is the Theme's `fade` duration. */
export const FADE_MS = Number.parseInt(THEME.motion.fade, 10);
/** The poster's fade into the canvas (the `.ent-poster` transition in the Theme). */
export const POSTER_FADE_MS = 800;
/** Each half of the black dip when a mode is chosen (the `.ent-black` transition in the Theme). */
export const DIP_MS = 200;

/** Checks a display name typed by the player. Returns the reason it is not valid, or undefined. */
export function displayNameProblem(name: string): string | undefined {
  if (name.length === 0) return 'Type a name first.';
  if (name.length > 16) return 'The name can have at most 16 characters.';
  if (!DISPLAY_NAME_PATTERN.test(name)) return 'Use letters, digits, spaces, "_" or "-" only.';
  return undefined;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  element.className = className;
  return element;
}

function pageSchedule(doc: Document): Schedule {
  const view = doc.defaultView;
  return (ms, callback) => {
    if (view === null) return () => undefined;
    const handle = view.setTimeout(callback, ms);
    return () => view.clearTimeout(handle);
  };
}

/** What the shell needs from one built screen: its root, what to focus when it appears, and how to react to busy and message changes. */
interface BuiltScreen {
  readonly root: HTMLElement;
  focus(): void;
  setBusy(busy: boolean): void;
  setMessage(text: string): void;
}

/**
 * The entrance shell. It opens in `loading` (title, rotating tip, bottom loader, over a poster with fog), and moves to `home`
 * about 400 ms after the progress reaches 1. Home and Room_Choice are built only when first shown, so no button exists while
 * the island loads. Text only, never HTML.
 */
export function createStartScreen(doc: Document, options: StartScreenOptions): StartScreen {
  installEntranceStyles(doc);
  const reduced = options.reducedMotion ?? false;
  const schedule = options.schedule ?? pageSchedule(doc);
  options.hudRoot?.classList.add('entrance-active');

  // Poster: a gradient with two fog layers, under every screen.
  const poster = el(doc, 'div', 'ent-poster');
  poster.setAttribute('aria-hidden', 'true');
  poster.append(el(doc, 'div', 'ent-fog ent-fog-a'), el(doc, 'div', 'ent-fog ent-fog-b'));

  // Loading screen: title, tip, Bottom_Loader. No controls.
  const loadingRoot = el(doc, 'div', 'ent-root ent-loading');
  loadingRoot.id = 'start-screen';
  const loadingTitle = el(doc, 'h1', 'ent-title');
  loadingTitle.textContent = GAME_TITLE;
  const tip = el(doc, 'p', 'ent-tip');
  tip.textContent = tipAt(0);
  loadingRoot.append(loadingTitle, tip);
  const loadBar: LoadingBar = createLoadingBar(doc, { id: 'start-load', label: 'Preparing the island', layout: 'bottom' });
  doc.body.append(poster, loadingRoot, loadBar.element);

  let screen: EntranceScreen = 'loading';
  let disposed = false;
  let failed = false;
  let finished = false;
  let busy = false;
  let messageText = '';
  let pending: ((choice: StartChoice) => void) | undefined;
  let built: { readonly home?: BuiltScreen; readonly rooms?: BuiltScreen } = {};
  const cancels = new Set<() => void>();

  const later = (ms: number, callback: () => void): void => {
    const cancel = schedule(ms, () => {
      cancels.delete(cancel);
      callback();
    });
    cancels.add(cancel);
  };

  let tipIndex = 0;
  const rotateTip = (): void => {
    if (screen !== 'loading') return;
    tipIndex += 1;
    tip.textContent = tipAt(tipIndex);
    later(TIP_INTERVAL_MS, rotateTip);
  };
  later(TIP_INTERVAL_MS, rotateTip);

  /** Hands the choice to whoever waits in `choose()`. */
  const resolveChoice = (choice: StartChoice): void => {
    if (busy || pending === undefined) return;
    const resolve = pending;
    pending = undefined;
    resolve(choice);
  };

  /** Home: the title and the four buttons. Play opens the room choice, Practice Solo resolves `offline`, the others open panels. */
  const buildHome = (): BuiltScreen =>
    buildHomeMenu(
      doc,
      {
        play: () => show('rooms'),
        practice: () => resolveChoice({ kind: 'offline' }),
        settings: () => options.panels?.open('settings'),
        credits: () => options.panels?.open('credits'),
      },
      () => busy,
    );

  /** Room_Choice: the name, Create room, a "Have a code?" reveal with the code and Join, and Back. */
  const buildRooms = (): BuiltScreen => buildChoiceForm(doc, options, resolveChoice, () => busy, () => show('home'));

  const show = (next: 'home' | 'rooms'): void => {
    const previous = screen;
    screen = next;
    let target = built[next];
    if (target === undefined) {
      target = next === 'home' ? buildHome() : buildRooms();
      built = { ...built, [next]: target };
      target.setMessage(messageText);
      target.setBusy(busy);
      target.root.classList.add('ent-fading');
      doc.body.append(target.root);
      void target.root.offsetWidth;
    }
    target.root.classList.remove('ent-fading', 'ent-hidden');
    target.focus();
    if (previous === 'loading') {
      loadingRoot.classList.add('ent-fading');
      loadBar.dispose();
      later(reduced ? 0 : FADE_MS, () => loadingRoot.remove());
    } else {
      built[previous === 'home' ? 'home' : 'rooms']?.root.classList.add('ent-hidden');
    }
  };

  // The dip belongs to the page, not to the shell: the shell is disposed when the mode starts, and the dip must outlive it
  // until the first real frame.
  let dip: HTMLElement | undefined;

  return {
    backdropReady() {
      if (disposed || poster.classList.contains('ent-fading')) return;
      poster.classList.add('ent-fading');
      later(reduced ? 0 : POSTER_FADE_MS, () => poster.remove());
    },
    raiseDip() {
      if (dip === undefined) {
        dip = el(doc, 'div', 'ent-black');
        dip.setAttribute('aria-hidden', 'true');
        doc.body.append(dip);
        void dip.offsetWidth;
      }
      dip.classList.add('ent-on');
    },
    lowerDip() {
      const current = dip;
      if (current === undefined) return;
      dip = undefined;
      current.classList.remove('ent-on');
      schedule(reduced ? 0 : DIP_MS, () => current.remove());
    },
    choose() {
      return new Promise<StartChoice>((resolve) => {
        pending = resolve;
      });
    },
    setBusy(next, text) {
      busy = next;
      if (text !== undefined) messageText = text;
      for (const target of [built.home, built.rooms]) {
        target?.setBusy(busy);
        if (text !== undefined) target?.setMessage(text);
      }
    },
    showMessage(text) {
      messageText = text;
      for (const target of [built.home, built.rooms]) target?.setMessage(text);
    },
    setProgress(progress, stage) {
      if (disposed || failed || finished || screen !== 'loading') return;
      if (progress >= 1) {
        finished = true;
        loadBar.setDone('Island ready');
        later(DONE_HOLD_MS, () => {
          if (!disposed && !failed && screen === 'loading') show('home');
        });
      } else {
        loadBar.setProgress(progress, stage);
      }
    },
    setLoadFailed() {
      if (disposed || finished || screen !== 'loading') return;
      failed = true;
      loadBar.setFailed('The island could not be loaded. Reload the page to try again.');
    },
    dispose() {
      disposed = true;
      pending = undefined;
      for (const cancel of cancels) cancel();
      cancels.clear();
      loadBar.dispose();
      loadingRoot.remove();
      built.home?.root.remove();
      built.rooms?.root.remove();
      poster.remove();
    },
  };
}

interface HomeActions {
  play(): void;
  practice(): void;
  settings(): void;
  credits(): void;
}

/**
 * Home: the game title and four buttons in a column (Play is primary). Tab and Shift+Tab move through them as in any page;
 * Up and Down arrows do the same and wrap, Home and End jump to the ends, and Enter or Space press the focused button.
 * While busy (a room request is running) the buttons are disabled.
 */
function buildHomeMenu(doc: Document, actions: HomeActions, isBusy: () => boolean): BuiltScreen {
  const root = el(doc, 'div', 'ent-root ent-home');
  root.id = 'start-home';
  const title = el(doc, 'h1', 'ent-title');
  title.textContent = GAME_TITLE;
  const menu = el(doc, 'div', 'ent-menu');
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', GAME_TITLE);

  const entries: ReadonlyArray<readonly [string, string, boolean, () => void]> = [
    ['Play', 'home-play', true, actions.play],
    ['Practice Solo', 'home-practice', false, actions.practice],
    ['Settings', 'home-settings', false, actions.settings],
    ['Credits', 'home-credits', false, actions.credits],
  ];
  const buttons = entries.map(([text, id, primary, run]) => {
    const button = el(doc, 'button', primary ? 'ent-button ent-button-primary' : 'ent-button');
    button.type = 'button';
    button.id = id;
    button.textContent = text;
    button.addEventListener('click', () => {
      if (!isBusy()) run();
    });
    return button;
  });

  const message = el(doc, 'div', 'ent-message');
  message.id = 'home-message';
  message.setAttribute('aria-live', 'polite');
  menu.append(...buttons);
  root.append(title, menu, message);

  menu.addEventListener('keydown', (event) => {
    const enabled = buttons.filter((button) => !button.disabled);
    if (enabled.length === 0) return;
    const at = enabled.findIndex((button) => button === doc.activeElement);
    let next: number;
    switch (event.key) {
      case 'ArrowDown':
        next = at < 0 ? 0 : (at + 1) % enabled.length;
        break;
      case 'ArrowUp':
        next = at < 0 ? enabled.length - 1 : (at - 1 + enabled.length) % enabled.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = enabled.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    enabled[next]?.focus();
  });

  const refresh = (): void => {
    const busy = isBusy();
    for (const button of buttons) button.disabled = busy;
  };
  refresh();

  return {
    root,
    focus: () => buttons[0]?.focus(),
    setBusy: () => refresh(),
    setMessage: (text) => {
      message.textContent = text;
    },
  };
}

/**
 * Room_Choice: name, Create room, and a "Have a code?" link that reveals the code field and Join. Back and Esc call `onBack`.
 * The code starts revealed when the page was opened with a code. Validation, busy state and messages are as before.
 */
function buildChoiceForm(
  doc: Document,
  options: StartScreenOptions,
  onChoice: (choice: StartChoice) => void,
  isBusy: () => boolean,
  onBack: () => void,
): BuiltScreen {
  const root = el(doc, 'div', 'ent-root ent-rooms');
  root.id = 'start-choice';
  const card = el(doc, 'div', 'ent-plate');
  root.append(card);

  const title = el(doc, 'h1', 'ent-title');
  title.style.fontSize = 'clamp(28px, 5vw, 44px)';
  title.textContent = GAME_TITLE;

  const label = (text: string, forId: string): HTMLLabelElement => {
    const element = el(doc, 'label', 'ent-label');
    element.textContent = text;
    element.htmlFor = forId;
    return element;
  };
  const button = (text: string, id: string, primary: boolean): HTMLButtonElement => {
    const element = el(doc, 'button', primary ? 'ent-button ent-button-primary' : 'ent-button');
    element.type = 'button';
    element.id = id;
    element.textContent = text;
    return element;
  };

  const nameInput = el(doc, 'input', 'ent-input');
  nameInput.id = 'start-name';
  nameInput.maxLength = 16;
  nameInput.autocomplete = 'off';
  nameInput.placeholder = 'Your name';
  nameInput.value = options.name;
  const nameProblem = el(doc, 'div', 'ent-problem');
  nameProblem.setAttribute('aria-live', 'polite');

  const createButton = button('Create room', 'start-create', true);

  const codeRow = el(doc, 'div', 'ent-row');
  const codeInput = el(doc, 'input', 'ent-input');
  codeInput.id = 'start-code';
  codeInput.maxLength = ROOM_CODE_LENGTH + 4;
  codeInput.placeholder = 'Room code';
  codeInput.autocomplete = 'off';
  codeInput.spellcheck = false;
  codeInput.value = normalizeRoomCode(options.code);
  codeInput.style.letterSpacing = '4px';
  codeInput.style.textTransform = 'uppercase';
  const joinButton = button('Join', 'start-join', false);
  codeRow.append(codeInput, joinButton);

  const codeLabel = label('Room code', 'start-code');
  const codeGroup = el(doc, 'div', 'ent-code');
  codeGroup.id = 'start-code-group';
  codeGroup.append(codeLabel, codeRow);

  const codeLink = el(doc, 'button', 'ent-link');
  codeLink.type = 'button';
  codeLink.id = 'start-have-code';
  codeLink.textContent = 'Have a code?';
  codeLink.setAttribute('aria-controls', codeGroup.id);

  const backButton = button('Back', 'start-back', false);

  const message = el(doc, 'div', 'ent-message');
  message.id = 'start-message';
  message.setAttribute('aria-live', 'polite');

  card.append(title, label('Name', 'start-name'), nameInput, nameProblem, createButton, codeLink, codeGroup, backButton, message);

  const setRevealed = (revealed: boolean): void => {
    codeGroup.classList.toggle('ent-hidden', !revealed);
    codeLink.setAttribute('aria-expanded', String(revealed));
  };
  setRevealed(codeInput.value !== '');

  const typedName = (): string => nameInput.value.trim();
  const typedCode = (): string => normalizeRoomCode(codeInput.value);

  const refresh = (): void => {
    const busy = isBusy();
    createButton.disabled = busy;
    backButton.disabled = busy;
    codeLink.disabled = busy;
    joinButton.disabled = busy || !ROOM_CODE_PATTERN.test(typedCode());
  };

  /** Checks the name for the two online choices, then passes the choice on. */
  const pick = (choice: StartChoice): void => {
    if (isBusy()) return;
    if (choice.kind !== 'offline') {
      const problem = displayNameProblem(typedName());
      nameProblem.textContent = problem ?? '';
      if (problem !== undefined) {
        nameInput.focus();
        return;
      }
    }
    onChoice(choice);
  };

  nameInput.addEventListener('input', () => {
    nameProblem.textContent = '';
  });
  codeInput.addEventListener('input', () => {
    const code = typedCode();
    if (codeInput.value !== code) codeInput.value = code;
    refresh();
  });
  codeInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !joinButton.disabled) pick({ kind: 'join', code: typedCode(), name: typedName() });
  });
  createButton.addEventListener('click', () => pick({ kind: 'create', name: typedName() }));
  joinButton.addEventListener('click', () => pick({ kind: 'join', code: typedCode(), name: typedName() }));
  codeLink.addEventListener('click', () => {
    if (isBusy()) return;
    setRevealed(true);
    codeInput.focus();
  });
  backButton.addEventListener('click', () => {
    if (!isBusy()) onBack();
  });
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || isBusy()) return;
    event.preventDefault();
    onBack();
  });

  refresh();
  return {
    root,
    focus: () => (options.name === '' ? nameInput : codeInput.value !== '' ? codeInput : createButton).focus(),
    setBusy: () => refresh(),
    setMessage: (text) => {
      message.textContent = text;
    },
  };
}
