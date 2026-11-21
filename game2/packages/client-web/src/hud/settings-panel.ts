import type { QualityController } from '../quality/quality-controller.js';
import type { QualityPresetName } from '../quality/quality-config.js';
import { installEntranceStyles } from '../start/entrance-theme.js';
import type { PanelHandle } from './panel-handle.js';

const LABELS: Readonly<Record<QualityPresetName, string>> = { low: 'Low', medium: 'Medium', high: 'High' };

export interface SettingsPanel extends PanelHandle {
  dispose(): void;
}

/**
 * A Settings button and a panel where the player picks Low, Medium or High, and may set the render scale on its own.
 * Changes apply at once. `firstRunRule` is the plain rule that picked the first-run preset, shown as text.
 * The panel is added to the page body so it stays above the entrance screens.
 */
export function createSettingsPanel(doc: Document, root: HTMLElement, quality: QualityController, firstRunRule: string): SettingsPanel {
  installEntranceStyles(doc);
  const button = doc.createElement('button');
  button.className = 'corner-button';
  button.textContent = 'Settings';
  button.style.cssText = 'position:absolute;bottom:8px;right:84px;font:12px system-ui,sans-serif;padding:4px 10px;';

  const panel = doc.createElement('div');
  panel.id = 'settings-panel';
  panel.className = 'ent-panel';
  panel.hidden = true;
  panel.style.width = 'min(360px,92vw)';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Settings');

  const header = doc.createElement('div');
  header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px;';
  const title = doc.createElement('div');
  title.textContent = 'Graphics quality';
  title.className = 'ent-label';
  const close = doc.createElement('button');
  close.className = 'ent-button';
  close.textContent = 'Close';
  header.append(title, close);

  const choices = doc.createElement('div');
  choices.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;';
  const presetButtons = new Map<QualityPresetName, HTMLButtonElement>();
  for (const name of quality.presets) {
    const choice = doc.createElement('button');
    choice.textContent = LABELS[name];
    choice.className = 'ent-button';
    choice.style.cssText = 'flex:1;text-align:center;padding-left:0.4em;padding-right:0.4em;';
    choice.addEventListener('click', () => {
      quality.set(name);
      choice.blur();
    });
    presetButtons.set(name, choice);
    choices.append(choice);
  }

  const advanced = doc.createElement('details');
  const summary = doc.createElement('summary');
  summary.textContent = 'Advanced';
  const scaleRow = doc.createElement('label');
  scaleRow.style.cssText = 'display:block;margin-top:6px;';
  const scaleText = doc.createElement('div');
  const slider = doc.createElement('input');
  slider.type = 'range';
  slider.min = '25';
  slider.max = '100';
  slider.step = '1';
  slider.style.cssText = 'width:100%;';
  const reset = doc.createElement('button');
  reset.textContent = 'Use the preset value';
  reset.className = 'ent-button';
  reset.style.cssText = 'margin-top:6px;';
  scaleRow.append(scaleText, slider);
  advanced.append(summary, scaleRow, reset);

  const note = doc.createElement('div');
  note.textContent = firstRunRule;
  note.style.cssText = 'margin-top:8px;opacity:0.75;';

  const hint = doc.createElement('div');
  hint.textContent = 'F2 switches to the next preset. Your choice is remembered.';
  hint.style.cssText = 'margin-top:4px;opacity:0.75;';

  panel.append(header, choices, advanced, note, hint);

  const refresh = (): void => {
    for (const [name, choice] of presetButtons) {
      const active = name === quality.preset;
      choice.style.fontWeight = active ? 'bold' : 'normal';
      choice.setAttribute('aria-pressed', String(active));
    }
    const percent = Math.round(quality.renderScale * 100);
    const custom = quality.renderScaleOverride !== undefined;
    scaleText.textContent = `Render scale ${percent}% ${custom ? '(your value)' : `(${LABELS[quality.preset]} preset)`}`;
    slider.value = String(percent);
    reset.disabled = !custom;
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') handle.close();
  };
  const handle: PanelHandle = {
    open(): void {
      if (!panel.hidden) return;
      panel.hidden = false;
      doc.addEventListener('keydown', onKey);
    },
    close(): void {
      if (panel.hidden) return;
      panel.hidden = true;
      doc.removeEventListener('keydown', onKey);
    },
    toggle(): void {
      if (panel.hidden) handle.open();
      else handle.close();
    },
  };

  button.addEventListener('click', () => {
    handle.toggle();
    button.blur();
  });
  close.addEventListener('click', () => handle.close());
  slider.addEventListener('input', () => {
    quality.setRenderScale(Number(slider.value) / 100);
  });
  slider.addEventListener('change', () => slider.blur());
  reset.addEventListener('click', () => {
    quality.setRenderScale(undefined);
    reset.blur();
  });

  const stop = quality.subscribe(refresh);
  refresh();
  root.append(button);
  doc.body.append(panel);
  return {
    ...handle,
    dispose(): void {
      handle.close();
      stop();
      button.remove();
      panel.remove();
    },
  };
}
