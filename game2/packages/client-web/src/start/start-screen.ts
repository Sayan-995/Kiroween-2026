import { DISPLAY_NAME_PATTERN } from '@game2/match-app';
import { createLoadingBar } from '../hud/loading-bar.js';
import type { LoadingBar } from '../hud/loading-bar.js';
import type { ProgressView } from '../hud/load-progress.js';
import { GAME_TITLE, THEME, createCloseButton, createFrame, createIcon, createIconButton, createLogo, installEntranceStyles } from './entrance-theme.js';
import type { IconName } from './entrance-theme.js';
import { createPlayerGuide } from './guide.js';
import { ROOM_CODE_LENGTH, ROOM_CODE_PATTERN, normalizeRoomCode } from './room-code.js';

export type StartChoice = { readonly kind: 'offline' } | { readonly kind: 'create'; readonly name: string } | { readonly kind: 'join'; readonly code: string; readonly name: string };

/** The screens of the entrance shell, one at a time. Settings and Credits are panels over `home`, not screens. */
export type EntranceScreen = 'loading' | 'home' | 'rooms';

/** Runs `callback` after `ms` milliseconds and returns a function that cancels it. Injected so tests can drive time. */
export type Schedule = (ms: number, callback: () => void) => () => void;

/** The handles the entrance uses to open the Settings and Credits panels (they come from the game through `onPanels`). */
export interface EntrancePanelHandles {
  /** Opens the panel. `onClose` is called once, when it closes again. */
  open(which: 'settings' | 'credits', onClose?: () => void): void;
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
  /** Timers for the fades. Default: the page's `setTimeout`. */
  readonly schedule?: Schedule;
  /** The element that holds the in-game buttons. It gets the `entrance-active` class (the game removes it when the mode is chosen). */
  readonly hudRoot?: HTMLElement;
  /**
   * `loading` (the first visit): the loading screen until the island is in, then Home. `home` (back from a game): Home at
   * once, over the island that is drawn already. Default: `loading`.
   */
  readonly startAt?: 'loading' | 'home';
  /**
   * The guide for new players (How to play on Home). `autoOpen` opens it the first time Home appears (a first visit);
   * `onSeen` is called when it closes, so the page can remember that. Default: not opened by itself.
   */
  readonly guide?: { readonly autoOpen: boolean; readonly onSeen?: () => void };
}

/** The guide opens this long after Home first appears, once Home has faded in. */
const GUIDE_DELAY_MS = 700;

/** The start screen also shows how far the island has loaded, since it loads from the moment the page opens. */
export interface StartScreen extends ProgressView {
  /** Resolves when the player presses a button with valid input. */
  choose(): Promise<StartChoice>;
  /** While busy the buttons are disabled and `text` is shown (for example "Joining…"). */
  setBusy(busy: boolean, text?: string): void;
  /** Shows a problem, for example a refusal from the server. */
  showMessage(text: string): void;
  /** The island is drawn on the canvas. Once the loading screen has gone, the plain backdrop fades out. Safe to call twice. */
  backdropReady(): void;
  /** Fades the screen to black (200 ms) when a mode that will start has been chosen. Safe to call twice. */
  raiseDip(): void;
  /** Fades the black away (200 ms) and removes it. Call it on the first real frame. Works after `dispose`. */
  lowerDip(): void;
  dispose(): void;
}

/** How long the full bar shows its done state before Home takes over. */
export const DONE_HOLD_MS = 400;
/** The fade between screens; it is the Theme's `fade` duration. */
export const FADE_MS = Number.parseInt(THEME.motion.fade, 10);
/** The backdrop's fade into the canvas (the `.ent-poster` transition in the Theme). */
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
 * The entrance shell. It opens in `loading` (the logo and the loading bar over a plain dark backdrop) and moves to `home`
 * about 400 ms after the progress reaches 1; the island then shows through. Home and Room_Choice are built only when
 * first shown, so no button exists while the island loads. Text only, never HTML.
 */
export function createStartScreen(doc: Document, options: StartScreenOptions): StartScreen {
  installEntranceStyles(doc);
  const reduced = options.reducedMotion ?? false;
  const schedule = options.schedule ?? pageSchedule(doc);
  const startAtHome = options.startAt === 'home';
  options.hudRoot?.classList.add('entrance-active');

  // The plain backdrop under the loading screen. The island is not shown until Home.
  const poster = el(doc, 'div', 'ent-poster');
  poster.setAttribute('aria-hidden', 'true');
  poster.append(el(doc, 'div', 'ent-fog ent-fog-a'), el(doc, 'div', 'ent-fog ent-fog-b'));
  // A soft shade over the island behind the menus, so their text stays readable.
  const veil = el(doc, 'div', 'ent-veil');
  veil.setAttribute('aria-hidden', 'true');
  const frame = createFrame(doc);

  // Loading screen: the logo and the loading bar. No controls.
  const loadingRoot = el(doc, 'div', 'ent-root ent-loading');
  loadingRoot.id = 'start-screen';
  loadingRoot.append(createLogo(doc, 'ent-logo-loading'));
  const loadBar: LoadingBar = createLoadingBar(doc, { id: 'start-load', label: 'Preparing the island', layout: 'bottom' });
  if (startAtHome) doc.body.append(veil, frame);
  else doc.body.append(poster, veil, loadingRoot, loadBar.element, frame);

  let screen: EntranceScreen = startAtHome ? 'home' : 'loading';
  let disposed = false;
  let failed = false;
  let finished = false;
  let busy = false;
  let backdrop = startAtHome;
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

  /** The plain backdrop goes once the island is drawn and the loading screen has gone. */
  const revealIsland = (): void => {
    if (disposed || !backdrop || screen === 'loading' || !poster.isConnected || poster.classList.contains('ent-fading')) return;
    poster.classList.add('ent-fading');
    later(reduced ? 0 : POSTER_FADE_MS, () => poster.remove());
  };

  /** Hands the choice to whoever waits in `choose()`. */
  const resolveChoice = (choice: StartChoice): void => {
    if (busy || pending === undefined) return;
    const resolve = pending;
    pending = undefined;
    resolve(choice);
  };

  /** The guide for new players, opened from How to play (and once by itself on a first visit). */
  const guide = createPlayerGuide(doc, { reducedMotion: reduced });
  const openGuide = (done?: () => void): void => {
    if (guide.isOpen) return;
    guide.open(() => {
      options.guide?.onSeen?.();
      done?.();
    });
  };

  /** Home: the logo and five buttons. Play opens the room choice, Practice Solo resolves `offline`, the others open panels. */
  const buildHome = (): BuiltScreen =>
    buildHomeMenu(
      doc,
      {
        play: () => show('rooms'),
        practice: () => resolveChoice({ kind: 'offline' }),
        guide: (done) => openGuide(done),
        settings: (done) => options.panels?.open('settings', done),
        credits: (done) => options.panels?.open('credits', done),
      },
      () => busy,
    );
  let guideOffered = false;
  /** On a first visit the guide opens by itself once, after Home has faded in. */
  const offerGuide = (): void => {
    if (guideOffered || options.guide?.autoOpen !== true) return;
    guideOffered = true;
    later(reduced ? 0 : GUIDE_DELAY_MS, () => {
      if (!disposed && screen === 'home' && !busy) openGuide(() => built.home?.focus());
    });
  };

  /** Room_Choice: the name, Create room, the code and Join, Back and the close button. */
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
    if (next === 'home') offerGuide();
    if (previous === 'loading') {
      loadingRoot.classList.add('ent-fading');
      loadBar.dispose();
      later(reduced ? 0 : FADE_MS, () => loadingRoot.remove());
      revealIsland();
    } else if (previous !== next) {
      built[previous === 'home' ? 'home' : 'rooms']?.root.classList.add('ent-hidden');
    }
  };
  if (startAtHome) show('home');

  // The dip belongs to the page, not to the shell: the shell is disposed when the mode starts, and the dip must outlive it
  // until the first real frame.
  let dip: HTMLElement | undefined;

  return {
    backdropReady() {
      backdrop = true;
      revealIsland();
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
      guide.dispose();
      loadBar.dispose();
      loadingRoot.remove();
      built.home?.root.remove();
      built.rooms?.root.remove();
      poster.remove();
      veil.remove();
      frame.remove();
    },
  };
}
interface HomeActions {
  play(): void;
  practice(): void;
  /** Opens the guide for new players; `done` is called when it closes. */
  guide(done: () => void): void;
  /** Opens Settings; `done` is called when it closes. */
  settings(done: () => void): void;
  credits(done: () => void): void;
}

/**
 * Home: the logo and five buttons in a column (Play, Practice Solo, How to Play, Settings, Credits). Tab and Shift+Tab move through them as in any page; Up and Down arrows do
 * the same and wrap, Home and End jump to the ends, and Enter or Space press the focused button. The button of an open
 * panel stays lit, and gets the focus back when the panel closes. While busy the buttons are disabled.
 */
function buildHomeMenu(doc: Document, actions: HomeActions, isBusy: () => boolean): BuiltScreen {
  const root = el(doc, 'div', 'ent-root ent-home');
  root.id = 'start-home';
  const title = el(doc, 'h1', '');
  title.style.margin = '0';
  title.append(createLogo(doc, 'ent-logo-home'));
  const menu = el(doc, 'div', 'ent-menu');
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', GAME_TITLE);

  const withPanel =
    (open: (done: () => void) => void) =>
    (button: HTMLButtonElement): void => {
      button.classList.add('ent-current');
      open(() => {
        button.classList.remove('ent-current');
        button.focus();
      });
    };
  const entries: ReadonlyArray<readonly [string, string, IconName, (button: HTMLButtonElement) => void]> = [
    ['Play', 'home-play', 'play', () => actions.play()],
    ['Practice Solo', 'home-practice', 'target', () => actions.practice()],
    ['How to Play', 'home-guide', 'help', withPanel((done) => actions.guide(done))],
    ['Settings', 'home-settings', 'gear', withPanel((done) => actions.settings(done))],
    ['Credits', 'home-credits', 'exit', withPanel((done) => actions.credits(done))],
  ];
  const buttons = entries.map(([text, id, icon, run]) => {
    const button = createIconButton(doc, { text, icon, id });
    button.addEventListener('click', () => {
      if (!isBusy()) run(button);
    });
    return button;
  });

  const message = el(doc, 'div', 'ent-message');
  message.id = 'home-message';
  message.style.textAlign = 'left';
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

/** A labelled row with an icon on the left, as in the Room_Choice card. */
function field(doc: Document, icon: IconName, label: HTMLElement, ...content: HTMLElement[]): HTMLElement {
  const row = el(doc, 'div', 'ent-field');
  row.append(createIcon(doc, icon, 'ent-icon ent-field-icon'), label, ...content);
  return row;
}

/**
 * Room_Choice: the logo over a gold-framed card with the name, Create room, the code with Join, and Back. Back, the close
 * button and Esc call `onBack`. Enter in the code field joins. Validation, busy state and messages are as before.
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
  const wrap = el(doc, 'div', 'ent-card-wrap');
  const card = el(doc, 'div', 'ent-plate');
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', 'Play online');
  const close = createCloseButton(doc, 'start-close', 'Back');
  close.classList.add('ent-card-close');
  wrap.append(createLogo(doc, 'ent-logo-card'), card, close);
  root.append(wrap);

  const label = (text: string, forId: string): HTMLLabelElement => {
    const element = el(doc, 'label', 'ent-label');
    element.textContent = text;
    element.htmlFor = forId;
    return element;
  };
  const caption = (text: string): HTMLElement => {
    const element = el(doc, 'div', 'ent-label');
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
  const nameBox = el(doc, 'div', '');
  nameBox.style.cssText = 'display:flex;flex-direction:column;gap:6px;';
  nameBox.append(nameInput, nameProblem);

  const createButton = createIconButton(doc, { text: 'Create room', icon: 'play', id: 'start-create', primary: true, className: 'ent-button-big ent-button-center' });

  const codeInput = el(doc, 'input', 'ent-input');
  codeInput.id = 'start-code';
  codeInput.maxLength = ROOM_CODE_LENGTH + 4;
  codeInput.placeholder = 'Enter room code...';
  codeInput.autocomplete = 'off';
  codeInput.spellcheck = false;
  codeInput.value = normalizeRoomCode(options.code);
  codeInput.style.textTransform = 'uppercase';
  const joinButton = createIconButton(doc, { text: 'Join', id: 'start-join', className: 'ent-button-small ent-button-center' });
  const codeRow = el(doc, 'div', 'ent-row');
  codeRow.append(codeInput, joinButton);

  const divider = el(doc, 'div', 'ent-divider');
  divider.textContent = 'Have a code?';

  const backButton = createIconButton(doc, { text: 'Back', icon: 'back', id: 'start-back', className: 'ent-button-small ent-button-center' });
  backButton.style.alignSelf = 'center';
  backButton.style.minWidth = '10em';

  const message = el(doc, 'div', 'ent-message');
  message.id = 'start-message';
  message.setAttribute('aria-live', 'polite');

  card.append(
    field(doc, 'user', label('Your name', 'start-name'), nameBox),
    field(doc, 'door', caption('Create room'), createButton),
    divider,
    field(doc, 'key', label('Enter code', 'start-code'), codeRow),
    message,
    backButton,
  );

  const typedName = (): string => nameInput.value.trim();
  const typedCode = (): string => normalizeRoomCode(codeInput.value);

  const refresh = (): void => {
    const busy = isBusy();
    createButton.disabled = busy;
    backButton.disabled = busy;
    close.disabled = busy;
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
  const back = (): void => {
    if (!isBusy()) onBack();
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
  backButton.addEventListener('click', back);
  close.addEventListener('click', back);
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