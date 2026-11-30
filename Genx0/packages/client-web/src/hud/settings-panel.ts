import type { VolumeControl } from '../audio/volume.js';
import type { QualityController } from '../quality/quality-controller.js';
import type { QualityPresetName } from '../quality/quality-config.js';
import { createCloseButton, createIcon, createIconButton, installEntranceStyles } from '../start/entrance-theme.js';
import type { IconName } from '../start/entrance-theme.js';
import { createPanelState } from './panel-handle.js';
import type { PanelHandle } from './panel-handle.js';

const LABELS: Readonly<Record<QualityPresetName, string>> = { low: 'Low', medium: 'Medium', high: 'High' };

/**
 * `home`: opened from the Home menu. Changes wait for Apply; Reset to defaults fills in the defaults; closing drops them.
 * `game`: opened while playing. Changes apply at once; Resume goes back to the game and Leave match goes to Home.
 */
export type SettingsVariant = 'home' | 'game';

/** What the in-game buttons do. */
export interface SettingsGameActions {
  /** Back to the game (the panel is closed already). Called from a click, so it may take the pointer. */
  resume(): void;
  /** Leave the match or the practice and go to Home. */
  leave(): void;
  /** The text of the leave button. Default: Leave match. */
  readonly leaveText?: string;
}

export interface SettingsPanelDeps {
  readonly quality: QualityController;
  readonly volume: VolumeControl;
  /** What Reset to defaults puts back. The render scale follows the preset again. */
  readonly defaults: { readonly preset: QualityPresetName; readonly volume: number };
}

export interface SettingsPanel extends PanelHandle {
  /** Switches between the Home and the in-game panel. Closes the panel. `actions` is needed for `game`. */
  setVariant(variant: SettingsVariant, actions?: SettingsGameActions): void;
  readonly variant: SettingsVariant;
  dispose(): void;
}

function section(doc: Document, icon: IconName, title: string): { root: HTMLElement } {
  const root = doc.createElement('div');
  root.className = 'ent-section';
  const heading = doc.createElement('div');
  heading.className = 'ent-section-title';
  const text = doc.createElement('span');
  text.textContent = title;
  heading.append(createIcon(doc, icon), text);
  root.append(heading);
  return { root };
}

/**
 * The Settings panel: graphics quality (Low, Medium, High) and the master volume, in the Theme's gold-framed plate.
 * A corner button opens it during play; Esc closes it. Added to the page body so it stays above the entrance screens.
 */
export function createSettingsPanel(doc: Document, root: HTMLElement, deps: SettingsPanelDeps): SettingsPanel {
  installEntranceStyles(doc);
  const { quality, volume } = deps;
  let variant: SettingsVariant = 'home';
  let actions: SettingsGameActions | undefined;

  const cornerButton = doc.createElement('button');
  // In a game the gear opens Settings; this plain button is for the debug view (F3).
  cornerButton.className = 'corner-button hud-debug-only';
  cornerButton.textContent = 'Settings';
  cornerButton.style.cssText = 'position:absolute;bottom:8px;right:84px;font:12px system-ui,sans-serif;padding:4px 10px;';

  const panel = doc.createElement('div');
  panel.id = 'settings-panel';
  panel.className = 'ent-panel ent-plate ent-panel-side';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Settings');

  const head = doc.createElement('div');
  head.className = 'ent-panel-head';
  const tab = doc.createElement('div');
  tab.className = 'ent-panel-tab';
  const tabText = doc.createElement('span');
  tabText.textContent = 'Settings';
  tab.append(createIcon(doc, 'gear'), tabText);
  const close = createCloseButton(doc, 'settings-close', 'Back');
  head.append(tab, close);

  // Graphics quality.
  const graphics = section(doc, 'monitor', 'Graphics quality');
  const segments = doc.createElement('div');
  segments.className = 'ent-segments';
  segments.setAttribute('role', 'group');
  segments.setAttribute('aria-label', 'Graphics quality');
  const presetButtons = new Map<QualityPresetName, HTMLButtonElement>();
  for (const name of quality.presets) {
    const choice = createIconButton(doc, { text: LABELS[name], id: `settings-quality-${name}`, className: 'ent-segment ent-button-center' });
    presetButtons.set(name, choice);
    segments.append(choice);
  }
  const heldNote = doc.createElement('div');
  heldNote.className = 'ent-note';
  heldNote.textContent = 'The menu always shows the island on Low. Your choice is used in the game.';
  graphics.root.append(segments, heldNote);

  // Audio.
  const audio = section(doc, 'speaker', 'Audio');
  const sliderRow = doc.createElement('label');
  sliderRow.className = 'ent-slider-row';
  const sliderText = doc.createElement('span');
  sliderText.textContent = 'Master volume';
  const slider = doc.createElement('input');
  slider.type = 'range';
  slider.id = 'settings-volume';
  slider.className = 'ent-range';
  slider.min = '0';
  slider.max = '100';
  slider.step = '1';
  const sliderValue = doc.createElement('output');
  sliderValue.htmlFor.add(slider.id);
  sliderRow.append(sliderText, slider, sliderValue);
  audio.root.append(sliderRow);

  // Footer: Reset and Apply at Home, Leave match and Resume in the game.
  const foot = doc.createElement('div');
  foot.className = 'ent-panel-foot';
  const reset = createIconButton(doc, { text: 'Reset to defaults', icon: 'reset', id: 'settings-reset', className: 'ent-button-small' });
  const apply = createIconButton(doc, { text: 'Apply', icon: 'check', id: 'settings-apply', primary: true, className: 'ent-button-small' });
  const leave = createIconButton(doc, { text: 'Leave match', icon: 'exit', id: 'settings-leave', className: 'ent-button-small' });
  const resume = createIconButton(doc, { text: 'Resume', icon: 'play', id: 'settings-resume', primary: true, className: 'ent-button-small' });
  foot.append(reset, apply, leave, resume);

  panel.append(head, graphics.root, audio.root, foot);

  // At Home the panel shows choices that wait for Apply; in the game it shows the live values.
  let pendingPreset: QualityPresetName = quality.preset;
  let pendingVolume = volume.volume;
  let pendingScaleReset = false;

  const shownPreset = (): QualityPresetName => (variant === 'home' ? pendingPreset : quality.preset);
  const shownVolume = (): number => (variant === 'home' ? pendingVolume : volume.volume);

  const refresh = (): void => {
    for (const [name, choice] of presetButtons) choice.setAttribute('aria-pressed', String(name === shownPreset()));
    const percent = Math.round(shownVolume() * 100);
    slider.value = String(percent);
    slider.style.setProperty('--ent-pct', `${percent}%`);
    sliderValue.textContent = `${percent}%`;
    const home = variant === 'home';
    reset.hidden = !home;
    apply.hidden = !home;
    leave.hidden = home;
    resume.hidden = home;
    heldNote.hidden = !home;
    close.setAttribute('aria-label', home ? 'Back' : 'Resume');
    close.title = home ? 'Back' : 'Resume';
    panel.classList.toggle('ent-panel-side', home);
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    handle.close();
  };

  const handle = createPanelState(
    () => {
      pendingPreset = quality.preset;
      pendingVolume = volume.volume;
      pendingScaleReset = false;
      refresh();
      panel.hidden = false;
      doc.addEventListener('keydown', onKey);
      presetButtons.get(shownPreset())?.focus();
    },
    () => {
      panel.hidden = true;
      doc.removeEventListener('keydown', onKey);
    },
  );

  for (const [name, choice] of presetButtons) {
    choice.addEventListener('click', () => {
      if (variant === 'home') pendingPreset = name;
      else quality.set(name);
      refresh();
    });
  }
  slider.addEventListener('input', () => {
    const next = Number(slider.value) / 100;
    if (variant === 'home') pendingVolume = next;
    else volume.set(next);
    refresh();
  });
  reset.addEventListener('click', () => {
    pendingPreset = deps.defaults.preset;
    pendingVolume = deps.defaults.volume;
    pendingScaleReset = true;
    refresh();
  });
  apply.addEventListener('click', () => {
    quality.set(pendingPreset);
    if (pendingScaleReset) quality.setRenderScale(undefined);
    volume.set(pendingVolume);
    handle.close();
  });
  const resumeGame = (): void => {
    handle.close();
    actions?.resume();
  };
  resume.addEventListener('click', resumeGame);
  leave.addEventListener('click', () => {
    handle.close();
    actions?.leave();
  });
  close.addEventListener('click', () => {
    if (variant === 'game') resumeGame();
    else handle.close();
  });
  cornerButton.addEventListener('click', () => {
    handle.toggle();
    cornerButton.blur();
  });

  const stopQuality = quality.subscribe(() => {
    if (handle.isOpen) refresh();
  });
  const stopVolume = volume.subscribe(() => {
    if (handle.isOpen) refresh();
  });
  refresh();
  root.append(cornerButton);
  doc.body.append(panel);

  return {
    open: () => handle.open(),
    close: () => handle.close(),
    toggle: () => handle.toggle(),
    get isOpen() {
      return handle.isOpen;
    },
    onClose: (listener) => handle.onClose(listener),
    onOpen: (listener) => handle.onOpen(listener),
    get variant() {
      return variant;
    },
    setVariant(next, nextActions): void {
      handle.close();
      variant = next;
      actions = nextActions;
      const leaveLabel = leave.querySelector('.ent-button-text');
      if (leaveLabel !== null) leaveLabel.textContent = nextActions?.leaveText ?? 'Leave match';
      refresh();
    },
    dispose(): void {
      handle.close();
      stopQuality();
      stopVolume();
      cornerButton.remove();
      panel.remove();
    },
  };
}