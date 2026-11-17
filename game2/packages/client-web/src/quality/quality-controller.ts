import { clampRenderScale } from '../view/post-processing.js';
import { QUALITY_PRESET_NAMES } from './quality-config.js';
import type { QualityConfig, QualityPresetName, QualitySettings } from './quality-config.js';

export type QualityListener = (settings: QualitySettings, preset: QualityPresetName) => void;

/** Holds the chosen preset and tells listeners when it changes. It never changes the preset by itself. */
export interface QualityController {
  readonly preset: QualityPresetName;
  /** The settings of the current preset. */
  readonly settings: QualitySettings;
  readonly presets: readonly QualityPresetName[];
  /** The render scale in use: the player's own value if one is set, otherwise the preset's. */
  readonly renderScale: number;
  /** The render scale the player set on its own, or undefined when the preset's value is used. */
  readonly renderScaleOverride: number | undefined;
  /** Switches preset and notifies listeners. Choosing the current preset does nothing. */
  set(preset: QualityPresetName): void;
  /** Sets the render scale apart from the preset (kept when the preset changes), or undefined to follow the preset again. */
  setRenderScale(scale: number | undefined): void;
  /** Goes to the next preset, from low to high and back to low. */
  cycle(): void;
  /** Calls `listener` after each change (not at registration). Returns a function that removes it. */
  subscribe(listener: QualityListener): () => void;
}

export function createQualityController(config: QualityConfig, initial: QualityPresetName, initialRenderScale?: number): QualityController {
  let preset = initial;
  let override = initialRenderScale === undefined ? undefined : clampRenderScale(initialRenderScale);
  const listeners = new Set<QualityListener>();
  const notify = (): void => {
    const settings = config.presets[preset];
    for (const listener of [...listeners]) listener(settings, preset);
  };
  return {
    get preset(): QualityPresetName {
      return preset;
    },
    get settings(): QualitySettings {
      return config.presets[preset];
    },
    get renderScale(): number {
      return override ?? config.presets[preset].renderScale;
    },
    get renderScaleOverride(): number | undefined {
      return override;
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
    subscribe(listener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
