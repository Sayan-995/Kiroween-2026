import type { FormId } from '@game2/contracts';
import { DISPLAY_NAME_PATTERN } from '@game2/match-app';
import type { AnimalOption } from '../forms/animal-choice.js';
import { createLoadingBar } from '../hud/loading-bar.js';
import type { ProgressView } from '../hud/load-progress.js';
import { ROOM_CODE_LENGTH, ROOM_CODE_PATTERN, normalizeRoomCode } from './room-code.js';

/** Every choice carries the animal that T turns the player into (undefined when the game has no animal). */
export type StartChoice =
  | { readonly kind: 'offline'; readonly animal: FormId | undefined }
  | { readonly kind: 'create'; readonly name: string; readonly animal: FormId | undefined }
  | { readonly kind: 'join'; readonly code: string; readonly name: string; readonly animal: FormId | undefined };

export interface StartScreenOptions {
  /** Name to put in the field, for example the one remembered from last time. */
  readonly name: string;
  /** Code to put in the field, for example from `?room=` in the address. */
  readonly code: string;
  /** The animals to pick from, in the order shown. Empty: the picker is left out. */
  readonly animals: readonly AnimalOption[];
  /** The animal picked at first, for example the one remembered from last time. */
  readonly animal: FormId | undefined;
}

/** The start screen also shows how far the island has loaded, since it loads from the moment the page opens. */
export interface StartScreen extends ProgressView {
  /** Resolves when the player presses a button with valid input. */
  choose(): Promise<StartChoice>;
  /** While busy the buttons are disabled and `text` is shown (for example "Joining…"). */
  setBusy(busy: boolean, text?: string): void;
  /** Shows a problem, for example a refusal from the server. */
  showMessage(text: string): void;
  dispose(): void;
}

/** Checks a display name typed by the player. Returns the reason it is not valid, or undefined. */
export function displayNameProblem(name: string): string | undefined {
  if (name.length === 0) return 'Type a name first.';
  if (name.length > 16) return 'The name can have at most 16 characters.';
  if (!DISPLAY_NAME_PATTERN.test(name)) return 'Use letters, digits, spaces, "_" or "-" only.';
  return undefined;
}

const PANEL_CSS =
  'position:fixed;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 40%,rgba(20,40,60,0.92),rgba(5,10,18,0.97));color:#fff;font:15px system-ui,sans-serif;';
const CARD_CSS = 'width:min(420px,90vw);max-height:88vh;overflow-y:auto;padding:28px;border-radius:10px;background:rgba(0,0,0,0.45);box-shadow:0 8px 32px rgba(0,0,0,0.5);display:flex;flex-direction:column;gap:14px;';
const INPUT_CSS = 'padding:10px 12px;border-radius:6px;border:1px solid #567;background:#0d1620;color:#fff;font:16px system-ui,sans-serif;';
const BUTTON_CSS = 'padding:10px 14px;border-radius:6px;border:0;font:600 15px system-ui,sans-serif;cursor:pointer;';

/** The first page: a name, then create a room, join one with a code, or practise alone. Text only, never HTML. */
export function createStartScreen(doc: Document, options: StartScreenOptions): StartScreen {
  const panel = doc.createElement('div');
  panel.id = 'start-screen';
  panel.style.cssText = PANEL_CSS;
  const card = doc.createElement('div');
  card.style.cssText = CARD_CSS;
  panel.append(card);

  const title = doc.createElement('h1');
  title.textContent = 'Battle on the island';
  title.style.cssText = 'margin:0 0 4px;font:700 26px system-ui,sans-serif;';

  const label = (text: string): HTMLLabelElement => {
    const element = doc.createElement('label');
    element.textContent = text;
    element.style.cssText = 'font:600 13px system-ui,sans-serif;color:#9bb;';
    return element;
  };
  const button = (text: string, background: string): HTMLButtonElement => {
    const element = doc.createElement('button');
    element.type = 'button';
    element.textContent = text;
    element.style.cssText = `${BUTTON_CSS}background:${background};color:#fff;`;
    return element;
  };

  const nameInput = doc.createElement('input');
  nameInput.id = 'start-name';
  nameInput.maxLength = 16;
  nameInput.autocomplete = 'off';
  nameInput.placeholder = 'Your name';
  nameInput.value = options.name;
  nameInput.style.cssText = INPUT_CSS;
  const nameProblem = doc.createElement('div');
  nameProblem.style.cssText = 'min-height:18px;color:#ff8080;font-size:13px;';

  const createButton = button('Create room', '#2f7d4f');
  createButton.id = 'start-create';

  const codeRow = doc.createElement('div');
  codeRow.style.cssText = 'display:flex;gap:8px;';
  const codeInput = doc.createElement('input');
  codeInput.id = 'start-code';
  codeInput.maxLength = ROOM_CODE_LENGTH + 4;
  codeInput.placeholder = 'Room code';
  codeInput.autocomplete = 'off';
  codeInput.spellcheck = false;
  codeInput.value = normalizeRoomCode(options.code);
  codeInput.style.cssText = `${INPUT_CSS}flex:1;letter-spacing:4px;text-transform:uppercase;`;
  const joinButton = button('Join', '#2f5f9d');
  joinButton.id = 'start-join';
  codeRow.append(codeInput, joinButton);

  const offlineButton = button('Practice offline', '#444c55');
  offlineButton.id = 'start-offline';

  // The animal that T turns the player into, one button per animal; the picked one is lit.
  let animal: FormId | undefined = options.animals.find((option) => option.id === options.animal)?.id ?? options.animals[0]?.id;
  const animalRow = doc.createElement('div');
  animalRow.id = 'start-animals';
  animalRow.setAttribute('role', 'radiogroup');
  animalRow.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
  const animalButtons = options.animals.map((option) => {
    const element = doc.createElement('button');
    element.type = 'button';
    element.id = `start-animal-${option.id}`;
    element.setAttribute('role', 'radio');
    element.dataset['animal'] = option.id;
    element.style.cssText = `${BUTTON_CSS}flex:1;min-width:110px;display:flex;flex-direction:column;align-items:flex-start;gap:2px;color:#fff;`;
    const name = doc.createElement('span');
    name.textContent = option.label;
    const detail = doc.createElement('span');
    detail.textContent = option.detail;
    detail.style.cssText = 'font:400 12px system-ui,sans-serif;color:#b9c4cc;';
    element.append(name, detail);
    element.addEventListener('click', () => {
      if (busy) return;
      animal = option.id;
      showAnimal();
    });
    return element;
  });
  animalRow.append(...animalButtons);
  const showAnimal = (): void => {
    for (const element of animalButtons) {
      const picked = element.dataset['animal'] === animal;
      element.setAttribute('aria-checked', picked ? 'true' : 'false');
      element.style.background = picked ? '#7a5c1e' : '#1d2a36';
      element.style.outline = picked ? '2px solid #ffd66b' : '1px solid #456';
    }
  };
  const animalSection: HTMLElement[] = options.animals.length === 0 ? [] : [label('Transform into (T in the game)'), animalRow];

  const message = doc.createElement('div');
  message.id = 'start-message';
  message.style.cssText = 'min-height:20px;color:#ffcc66;font-size:14px;white-space:pre-wrap;';

  const loadBar = createLoadingBar(doc, { id: 'start-load', label: 'Preparing the island' });
  loadBar.element.style.cssText = 'margin-top:4px;padding-top:14px;border-top:1px solid rgba(0,240,255,0.15);';

  card.append(title, label('Name'), nameInput, nameProblem, ...animalSection, createButton, label('Join a friend'), codeRow, offlineButton, message, loadBar.element);
  doc.body.append(panel);

  let busy = false;
  let pending: ((choice: StartChoice) => void) | undefined;

  const typedName = (): string => nameInput.value.trim();
  const typedCode = (): string => normalizeRoomCode(codeInput.value);

  const refresh = (): void => {
    createButton.disabled = busy;
    offlineButton.disabled = busy;
    joinButton.disabled = busy || !ROOM_CODE_PATTERN.test(typedCode());
    for (const element of animalButtons) element.disabled = busy;
    for (const element of [createButton, joinButton, offlineButton, ...animalButtons]) element.style.opacity = element.disabled ? '0.5' : '1';
  };

  /** Hands the choice to whoever waits in `choose()`, after checking the name for the two online choices. */
  const pick = (choice: StartChoice): void => {
    if (busy || pending === undefined) return;
    if (choice.kind !== 'offline') {
      const problem = displayNameProblem(typedName());
      nameProblem.textContent = problem ?? '';
      if (problem !== undefined) {
        nameInput.focus();
        return;
      }
    }
    const resolve = pending;
    pending = undefined;
    resolve(choice);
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
    if (event.key === 'Enter' && !joinButton.disabled) pick({ kind: 'join', code: typedCode(), name: typedName(), animal });
  });
  createButton.addEventListener('click', () => pick({ kind: 'create', name: typedName(), animal }));
  joinButton.addEventListener('click', () => pick({ kind: 'join', code: typedCode(), name: typedName(), animal }));
  offlineButton.addEventListener('click', () => pick({ kind: 'offline', animal }));

  showAnimal();
  refresh();
  (options.name === '' ? nameInput : codeInput).focus();

  return {
    choose() {
      return new Promise<StartChoice>((resolve) => {
        pending = resolve;
      });
    },
    setBusy(next, text) {
      busy = next;
      if (text !== undefined) message.textContent = text;
      refresh();
    },
    showMessage(text) {
      message.textContent = text;
    },
    setProgress(progress, stage) {
      if (progress >= 1) loadBar.setDone('Island ready, no wait in the match');
      else loadBar.setProgress(progress, stage);
    },
    setLoadFailed() {
      loadBar.setFailed('The island could not be loaded. Reload the page to try again.');
    },
    dispose() {
      pending = undefined;
      loadBar.dispose();
      panel.remove();
    },
  };
}
