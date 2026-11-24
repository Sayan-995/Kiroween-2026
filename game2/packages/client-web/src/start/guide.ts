import { artMarkup } from './guide-art.js';
import { GUIDE_STAGES } from './guide-content.js';
import type { GuideStage, GuideStep, MousePart } from './guide-content.js';
import { GUIDE_KEYBOARD_URL, KEYBOARD_PICTURE, KEYBOARD_VIEW, KEY_BOXES } from './guide-keys.js';
import type { KeyId } from './guide-keys.js';
import { installGuideStyles } from './guide-styles.js';
import { createCloseButton, createIcon, createIconButton, installEntranceStyles } from './entrance-theme.js';

export interface PlayerGuideOptions {
  /** The visitor asked for less motion: no slides, no animations, no automatic stepping. */
  readonly reducedMotion?: boolean;
}

export interface PlayerGuide {
  /** Shows the guide from its first stage. `onClose` is called once, when it closes again. */
  open(onClose?: () => void): void;
  close(): void;
  readonly isOpen: boolean;
  dispose(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
/** How long each action of a stage is shown before the next one. */
export const STEP_MS = 4200;
/** The slide out of the old stage before the new one comes in. */
const SLIDE_MS = 240;
/** The overlay's fade out (the `.gd-overlay` transition). */
const FADE_MS = 320;

const MOUSE_LABELS: Readonly<Record<MousePart, string>> = { move: 'Mouse', left: 'Left click', right: 'Right click' };

function svgEl<K extends keyof SVGElementTagNameMap>(doc: Document, tag: K, attributes: Readonly<Record<string, string | number>>): SVGElementTagNameMap[K] {
  const element = doc.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

function div(doc: Document, className: string, text?: string): HTMLDivElement {
  const element = doc.createElement('div');
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

/** The keyboard picture with a box over every key the guide can light. */
function buildKeyboard(doc: Document): { readonly root: SVGSVGElement; light(step: GuideStep): void } {
  const v = KEYBOARD_VIEW;
  const root = svgEl(doc, 'svg', { viewBox: `${v.x} ${v.y} ${v.width} ${v.height}`, class: 'gd-keyboard', role: 'img', 'aria-label': 'Keyboard with the keys of this action lit' });
  const defs = svgEl(doc, 'defs', {});
  const clip = svgEl(doc, 'clipPath', { id: 'gd-keyboard-clip' });
  clip.append(svgEl(doc, 'rect', { x: v.x, y: v.y, width: v.width, height: v.height, rx: v.corner }));
  defs.append(clip);
  const picture = svgEl(doc, 'image', { href: GUIDE_KEYBOARD_URL, x: 0, y: 0, width: KEYBOARD_PICTURE.width, height: KEYBOARD_PICTURE.height, 'clip-path': 'url(#gd-keyboard-clip)', preserveAspectRatio: 'none' });
  root.append(defs, picture);
  const keys = new Map<KeyId, SVGRectElement>();
  for (const [id, box] of Object.entries(KEY_BOXES) as [KeyId, (typeof KEY_BOXES)[KeyId]][]) {
    const rect = svgEl(doc, 'rect', { x: box.x - 1.5, y: box.y - 1.5, width: box.width + 3, height: box.height + 3, rx: 3, class: 'gk-key' });
    keys.set(id, rect);
    root.append(rect);
  }
  return {
    root,
    light(step) {
      for (const rect of keys.values()) {
        rect.classList.remove('gk-on', 'gk-hold');
        rect.style.removeProperty('--gk-delay');
      }
      step.keys.forEach((id, index) => {
        const rect = keys.get(id);
        if (rect === undefined) return;
        rect.classList.add('gk-on');
        if (step.hold === true) rect.classList.add('gk-hold');
        // Keys of one action are pressed one after another, as the player would.
        else rect.style.setProperty('--gk-delay', `${index * 0.22}s`);
      });
    },
  };
}

/** A mouse drawing whose buttons and move arrows light up. */
function buildMouse(doc: Document): { readonly root: SVGSVGElement; light(step: GuideStep): void } {
  const root = svgEl(doc, 'svg', { viewBox: '0 0 60 92', class: 'gd-mouse', role: 'img', 'aria-label': 'Mouse' });
  const arrows = svgEl(doc, 'g', { class: 'gm-arrows' });
  arrows.append(svgEl(doc, 'path', { d: 'M4 46 l-3 -4 M4 46 l-3 4 M56 46 l3 -4 M56 46 l3 4' }));
  const body = svgEl(doc, 'path', { class: 'gm-body', d: 'M30 6 C14 6 8 18 8 34 V62 C8 78 18 88 30 88 C42 88 52 78 52 62 V34 C52 18 46 6 30 6 Z' });
  const left = svgEl(doc, 'path', { class: 'gm-part', d: 'M29 8 C16 9 10 19 10 34 V38 H29 Z' });
  const right = svgEl(doc, 'path', { class: 'gm-part', d: 'M31 8 C44 9 50 19 50 34 V38 H31 Z' });
  const wheel = svgEl(doc, 'rect', { class: 'gm-part', x: 27, y: 16, width: 6, height: 12, rx: 3 });
  root.append(arrows, body, left, right, wheel);
  return {
    root,
    light(step) {
      root.classList.toggle('gm-on', step.mouse !== undefined);
      root.classList.toggle('gm-hold', step.hold === true);
      left.classList.toggle('gm-lit', step.mouse === 'left');
      right.classList.toggle('gm-lit', step.mouse === 'right');
      arrows.classList.toggle('gm-lit', step.mouse === 'move');
    },
  };
}

/** The keycaps for a step's heading. */
function capsOf(doc: Document, step: GuideStep): HTMLElement[] {
  const caps: HTMLElement[] = step.keys.map((id) => {
    const cap = doc.createElement('kbd');
    cap.className = 'gd-cap';
    cap.textContent = KEY_BOXES[id].label;
    return cap;
  });
  if (step.mouse !== undefined) {
    const cap = doc.createElement('kbd');
    cap.className = 'gd-cap';
    cap.textContent = MOUSE_LABELS[step.mouse];
    caps.push(cap);
  }
  if (step.hold === true) caps.push(div(doc, 'gd-hold', 'hold'));
  return caps;
}

/**
 * The guide for new players: a card over the start screen that teaches the keys in six stages (look, move, fight,
 * transform, animal powers, a match). Each stage shows up to three actions of one kind; it steps through them on its
 * own, lighting the keys on the keyboard picture and playing that action's moment in the stage picture. Next and Back
 * (or the arrow keys) change the stage with a slide; Esc, the close button or Skip close the guide. Text only, never HTML,
 * except the guide's own fixed picture markup.
 */
export function createPlayerGuide(doc: Document, options: PlayerGuideOptions = {}): PlayerGuide {
  const reduced = options.reducedMotion ?? false;
  const view = doc.defaultView;
  let overlay: HTMLElement | undefined;
  let onClosed: (() => void) | undefined;
  let stageIndex = 0;
  let stepIndex = 0;
  let stepTimer: number | undefined;
  let slideTimer: number | undefined;
  let removeTimer: number | undefined;
  /** Parts of the open card that change with the stage. */
  let parts:
    | {
        readonly stage: HTMLElement;
        readonly count: HTMLElement;
        readonly pips: readonly HTMLButtonElement[];
        readonly back: HTMLButtonElement;
        readonly next: HTMLButtonElement;
        readonly nextLabel: HTMLElement;
        readonly keyboard: ReturnType<typeof buildKeyboard>;
        readonly mouse: ReturnType<typeof buildMouse>;
        art?: SVGSVGElement;
        steps?: readonly HTMLButtonElement[];
      }
    | undefined;

  const clearTimer = (handle: number | undefined): void => {
    if (handle !== undefined) view?.clearTimeout(handle);
  };

  const current = (): GuideStage => GUIDE_STAGES[stageIndex] ?? GUIDE_STAGES[0]!;

  /** Shows action `index` of the stage: its keys, its mouse part, its scene, and the bar that counts down to the next. */
  const showStep = (index: number): void => {
    if (parts === undefined) return;
    const stage = current();
    stepIndex = (index + stage.steps.length) % stage.steps.length;
    const step = stage.steps[stepIndex];
    if (step === undefined) return;
    parts.keyboard.light(step);
    parts.mouse.light(step);
    parts.art?.setAttribute('data-scene', step.scene);
    for (const scene of parts.art?.querySelectorAll('.gd-scene') ?? []) scene.classList.toggle('gd-on', scene.getAttribute('data-scene') === step.scene);
    parts.steps?.forEach((button, i) => {
      const now = i === stepIndex;
      button.classList.toggle('gd-now', now);
      button.setAttribute('aria-current', now ? 'step' : 'false');
      // Restart the countdown bar of the shown action.
      const bar = button.querySelector<HTMLElement>('.gd-step-bar');
      if (bar !== null && now) {
        bar.style.animation = 'none';
        void bar.offsetWidth;
        bar.style.removeProperty('animation');
      }
    });
    clearTimer(stepTimer);
    stepTimer = reduced ? undefined : view?.setTimeout(() => showStep(stepIndex + 1), STEP_MS);
  };

  /** Fills the stage part of the card with stage `index`. */
  const fillStage = (index: number): void => {
    if (parts === undefined) return;
    stageIndex = index;
    const stage = current();
    const title = doc.createElement('h2');
    title.className = 'gd-title';
    title.id = 'gd-title';
    title.textContent = stage.title;
    const lead = doc.createElement('p');
    lead.className = 'gd-lead';
    lead.textContent = stage.lead;

    const art = svgEl(doc, 'svg', { viewBox: '0 0 320 200', class: 'gd-art', 'aria-hidden': 'true' });
    // The stage's own fixed picture markup (guide-art.ts), never outside text.
    art.innerHTML = artMarkup(stage.art);

    const list = doc.createElement('ol');
    list.className = 'gd-steps';
    const steps = stage.steps.map((step, i) => {
      const item = doc.createElement('li');
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'gd-step';
      button.style.setProperty('--gd-step-ms', `${STEP_MS}ms`);
      const number = div(doc, 'gd-step-no', String(i + 1));
      const words = div(doc, '');
      const head = div(doc, 'gd-step-head');
      const name = doc.createElement('span');
      name.textContent = step.title;
      head.append(name, ...capsOf(doc, step));
      words.append(head, div(doc, 'gd-step-text', step.text));
      button.append(number, words, div(doc, 'gd-step-bar'));
      button.addEventListener('click', () => showStep(i));
      item.append(button);
      list.append(item);
      return button;
    });

    const body = div(doc, 'gd-body');
    body.append(art, list);
    parts.stage.replaceChildren(title, lead, body);
    parts.art = art;
    parts.steps = steps;

    const total = GUIDE_STAGES.length;
    parts.count.textContent = `Stage ${index + 1} of ${total}`;
    parts.pips.forEach((pip, i) => {
      pip.classList.toggle('gd-done', i < index);
      pip.classList.toggle('gd-now', i === index);
      pip.setAttribute('aria-current', i === index ? 'step' : 'false');
    });
    parts.back.disabled = index === 0;
    parts.nextLabel.textContent = index === total - 1 ? "Let's play" : 'Next';
    showStep(0);
  };

  /** Slides the old stage out toward `direction` and the new one in from the other side. */
  const goTo = (index: number): void => {
    if (parts === undefined || index < 0 || index >= GUIDE_STAGES.length || index === stageIndex) return;
    const forward = index > stageIndex;
    const stage = parts.stage;
    clearTimer(slideTimer);
    if (reduced) {
      fillStage(index);
      return;
    }
    stage.classList.add(forward ? 'gd-exit-l' : 'gd-exit-r');
    slideTimer = view?.setTimeout(() => {
      stage.classList.remove('gd-exit-l', 'gd-exit-r');
      stage.classList.add(forward ? 'gd-enter-r' : 'gd-enter-l');
      fillStage(index);
      void stage.offsetWidth;
      stage.classList.remove('gd-enter-r', 'gd-enter-l');
    }, SLIDE_MS);
  };

  const build = (): HTMLElement => {
    installEntranceStyles(doc);
    installGuideStyles(doc);
    const root = div(doc, 'gd-overlay');
    root.id = 'player-guide';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'gd-title');
    const card = div(doc, 'ent-plate gd-card');

    const top = div(doc, 'gd-top');
    const tab = div(doc, 'ent-panel-tab');
    tab.append(createIcon(doc, 'help'));
    const tabText = doc.createElement('span');
    tabText.textContent = 'How to play';
    tab.append(tabText);
    const count = div(doc, 'gd-count');
    const closeButton = createCloseButton(doc, 'guide-close', 'Close the guide');
    top.append(tab, count, closeButton);

    const pipRow = div(doc, 'gd-pips');
    const pips = GUIDE_STAGES.map((stage, i) => {
      const pip = doc.createElement('button');
      pip.type = 'button';
      pip.className = 'gd-pip';
      pip.setAttribute('aria-label', `Stage ${i + 1}: ${stage.title}`);
      pip.title = stage.title;
      pip.addEventListener('click', () => goTo(i));
      pipRow.append(pip);
      return pip;
    });

    const stage = div(doc, 'gd-stage');
    stage.setAttribute('aria-live', 'polite');
    const keyboard = buildKeyboard(doc);
    const mouse = buildMouse(doc);
    const inputs = div(doc, 'gd-inputs');
    inputs.append(keyboard.root, mouse.root);

    const foot = div(doc, 'gd-foot');
    const skip = doc.createElement('button');
    skip.type = 'button';
    skip.className = 'gd-skip';
    skip.id = 'guide-skip';
    skip.textContent = 'Skip the guide';
    const hint = div(doc, 'gd-keys-hint', '\u2190 \u2192 change stage \u00b7 Esc closes');
    const back = createIconButton(doc, { text: 'Back', icon: 'back', id: 'guide-back', className: 'ent-button-small' });
    const next = createIconButton(doc, { text: 'Next', icon: 'play', id: 'guide-next', primary: true, className: 'ent-button-small' });
    const nextLabel = next.querySelector<HTMLElement>('.ent-button-text') ?? next;
    foot.append(skip, hint, back, next);

    card.append(top, pipRow, stage, inputs, foot);
    root.append(card);

    closeButton.addEventListener('click', () => guide.close());
    skip.addEventListener('click', () => guide.close());
    back.addEventListener('click', () => goTo(stageIndex - 1));
    next.addEventListener('click', () => {
      if (stageIndex >= GUIDE_STAGES.length - 1) guide.close();
      else goTo(stageIndex + 1);
    });
    // The guide owns these keys while it is open; the game's own Esc (Settings) sees them as handled.
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') guide.close();
      else if (event.key === 'ArrowRight') goTo(stageIndex + 1);
      else if (event.key === 'ArrowLeft') goTo(stageIndex - 1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    });
    // A click on the dark area around the card closes it too.
    root.addEventListener('click', (event) => {
      if (event.target === root) guide.close();
    });

    parts = { stage, count, pips, back, next, nextLabel, keyboard, mouse };
    return root;
  };

  const guide: PlayerGuide = {
    open(onClose) {
      clearTimer(removeTimer);
      onClosed = onClose;
      if (overlay !== undefined) overlay.remove();
      parts = undefined;
      overlay = build();
      doc.body.append(overlay);
      stageIndex = -1;
      fillStage(0);
      void overlay.offsetWidth;
      overlay.classList.add('gd-open');
      doc.getElementById('guide-next')?.focus();
    },
    close() {
      const closing = overlay;
      if (closing === undefined) return;
      overlay = undefined;
      clearTimer(stepTimer);
      clearTimer(slideTimer);
      stepTimer = undefined;
      parts = undefined;
      closing.classList.remove('gd-open');
      const done = (): void => closing.remove();
      if (reduced || view === null) done();
      else removeTimer = view.setTimeout(done, FADE_MS);
      const callback = onClosed;
      onClosed = undefined;
      callback?.();
    },
    get isOpen() {
      return overlay !== undefined;
    },
    dispose() {
      onClosed = undefined;
      guide.close();
      clearTimer(removeTimer);
      doc.getElementById('player-guide')?.remove();
    },
  };
  return guide;
}
