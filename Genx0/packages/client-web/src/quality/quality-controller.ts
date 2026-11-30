import { clampRenderScale } from '../view/post-processing.js';
import { QUALITY_PRESET_NAMES } from './quality-config.js';
import type { QualityConfig, QualityPresetName, QualitySettings } from './quality-config.js';

export type QualityListener = (settings: QualitySettings, preset: QualityPresetName) => void;

/**
 * Holds the chosen preset and tells listeners when it changes. It never changes the player's choice by itself.
 * A hold (the menu shows the island at its best) draws with other values for a while without changing the choice.
 */
export interface QualityController {
  /** The player's choice. A hold does not change it. */
  readonly preset: QualityPresetName;
  /** The settings drawn with now: the held preset's while a hold is on, otherwise the chosen preset's. */
  readonly settings: QualitySettings;
  readonly presets: readonly QualityPresetName[];
  /** The render scale drawn with now: the held one, else the player's own value if one is set, else the preset's. */
  readonly renderScale: number;
  /** The render scale the player set on its own, or undefined when the preset's value is used. */
  readonly renderScaleOverride: number | undefined;
  /** True while a hold is on. */
  readonly held: boolean;
  /** Switches preset and notifies listeners. Choosing the current preset does nothing. */
  set(preset: QualityPresetName): void;
  /** Sets the render scale apart from the preset (kept when the preset changes), or undefined to follow the preset again. */
  setRenderScale(scale: number | undefined): void;
  /** Goes to the next preset, from low to high and back to low. */
  cycle(): void;
  /**
   * Draws with `preset` at `renderScale` until the returned function is called, whatever the player chooses meanwhile.
   * The choice is kept and takes over again on release. A second hold replaces the first. Release is safe to call twice.
   */
  hold(preset: QualityPresetName, renderScale: number): () => void;
  /** Calls `listener` after each change (not at registration). Returns a function that removes it. */
  subscribe(listener: QualityListener): () => void;
}

export function createQualityController(config: QualityConfig, initial: QualityPresetName, initialRenderScale?: number): QualityController {
  let preset = initial;
  let override = initialRenderScale === undefined ? undefined : clampRenderScale(initialRenderScale);
  let holding: { readonly preset: QualityPresetName; readonly renderScale: number; readonly id: number } | undefined;
  let holds = 0;
  const listeners = new Set<QualityListener>();
  const effectiveSettings = (): QualitySettings => config.presets[holding?.preset ?? preset];
  const notify = (): void => {
    const settings = effectiveSettings();
    for (const listener of [...listeners]) listener(settings, preset);
  };
  return {
    get preset(): QualityPresetName {
      return preset;
    },
    get settings(): QualitySettings {
      return effectiveSettings();
    },
    get renderScale(): number {
      return holding?.renderScale ?? override ?? config.presets[preset].renderScale;
    },
    get renderScaleOverride(): number | undefined {
      return override;
    },
    get held(): boolean {
      return holding !== undefined;
    },
    presets: QUALITY_PRESET_NAMES,
    set(next): void {
      if (next === preset) return;
      preset = next;
      notify();
    },
    setRenderScale(scale): void {
      const next = scale === undefined ? undefined : clampRenderScale(scale);
      if (next === override) return;
      override = next;
      notify();
    },
    cycle(): void {
      const index = QUALITY_PRESET_NAMES.indexOf(preset);
      preset = QUALITY_PRESET_NAMES[(index + 1) % QUALITY_PRESET_NAMES.length] ?? preset;
      notify();
    },
    hold(heldPreset, renderScale): () => void {
      holds += 1;
      const id = holds;
      holding = { preset: heldPreset, renderScale: clampRenderScale(renderScale), id };
      notify();
      return () => {
        if (holding?.id !== id) return;
        holding = undefined;
        notify();
      };
    },
    subscribe(listener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}