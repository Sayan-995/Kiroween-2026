import type { QualityController } from '../quality/quality-controller.js';
import type { QualityPresetName } from '../quality/quality-config.js';

const LABELS: Readonly<Record<QualityPresetName, string>> = { low: 'Low', medium: 'Medium', high: 'High' };

export interface SettingsPanel {
  dispose(): void;
}

/**
 * A Settings button and a panel where the player picks Low, Medium or High, and may set the render scale on its own.
 * Changes apply at once. `firstRunRule` is the plain rule that picked the first-run preset, shown as text.
 */
export function createSettingsPanel(doc: Document, root: HTMLElement, quality: QualityController, firstRunRule: string): SettingsPanel {
  const button = doc.createElement('button');
  button.className = 'corner-button';
  button.textContent = 'Settings';
  button.style.cssText = 'position:absolute;bottom:8px;right:84px;font:12px system-ui,sans-serif;padding:4px 10px;';

  const panel = doc.createElement('div');
  panel.id = 'settings-panel';
  panel.style.cssText =
    'position:absolute;bottom:40px;right:8px;width:min(320px,90vw);display:none;font:12px/1.4 system-ui,sans-serif;background:rgba(0,0,0,0.8);padding:10px 12px;border-radius:4px;';

  const title = doc.createElement('div');
  title.textContent = 'Graphics quality';
  title.style.cssText = 'font-weight:bold;margin-bottom:6px;';

  const choices = doc.createElement('div');
  choices.style.cssText = 'display:flex;gap:6px;margin-bottom:8px;';
  const presetButtons = new Map<QualityPresetName, HTMLButtonElement>();
  for (const name of quality.presets) {
    const choice = doc.createElement('button');
    choice.textContent = LABELS[name];
    choice.style.cssText = 'flex:1;padding:4px 0;';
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
  reset.style.cssText = 'margin-top:4px;padding:2px 8px;';
  scaleRow.append(scaleText, slider);
  advanced.append(summary, scaleRow, reset);

  const note = doc.createElement('div');
  note.textContent = firstRunRule;
  note.style.cssText = 'margin-top:8px;opacity:0.75;';

  const hint = doc.createElement('div');
  hint.textContent = 'F2 switches to the next preset. Your choice is remembered.';
  hint.style.cssText = 'margin-top:4px;opacity:0.75;';

  panel.append(title, choices, advanced, note, hint);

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

  button.addEventListener('click', () => {
    panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
    button.blur();
  });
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
  root.append(button, panel);
  return {
    dispose(): void {
      stop();
      button.remove();
      panel.remove();
    },
  };
}
