import { isQualityPresetName } from './quality-config.js';
import type { QualityPresetName } from './quality-config.js';
import type { QualityController } from './quality-controller.js';
import { clampRenderScale } from '../view/post-processing.js';

/** Where the player's choice is kept between visits. Injected; the browser version wraps `localStorage`. */
export interface PreferenceStore {
  read(): string | null;
  write(value: string): void;
}

/** What the player chose. `renderScale` is set only when the player moved it on its own. */
export interface QualityPreferences {
  readonly preset: QualityPresetName;
  readonly renderScale?: number;
}

/** The preset a first visit starts on, and the rule shown to the player. It does not depend on the machine. */
export const FIRST_RUN_PRESET: QualityPresetName = 'medium';
export const FIRST_RUN_RULE = 'First visit: Medium, for every machine. Nothing is measured, and the game never changes your choice.';

const FORMAT_VERSION = 1;

/** Reads the saved choice. Missing, damaged or unknown data gives the first-run default. */
export function loadQualityPreferences(store: PreferenceStore): QualityPreferences {
  let raw: string | null;
  try {
    raw = store.read();
  } catch {
    return { preset: FIRST_RUN_PRESET };
  }
  if (raw === null) return { preset: FIRST_RUN_PRESET };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { preset: FIRST_RUN_PRESET };
  }
  if (typeof data !== 'object' || data === null) return { preset: FIRST_RUN_PRESET };
  const record = data as Record<string, unknown>;
  if (record.v !== FORMAT_VERSION || !isQualityPresetName(record.preset)) return { preset: FIRST_RUN_PRESET };
  const scale = record.renderScale;
  if (typeof scale === 'number' && Number.isFinite(scale)) return { preset: record.preset, renderScale: clampRenderScale(scale) };
  return { preset: record.preset };
}

/** Saves the choice each time it changes. A store that fails (full, or blocked by the browser) is ignored: the choice then lasts for this visit only. */
export function persistQualityChoice(quality: QualityController, store: PreferenceStore): () => void {
  return quality.subscribe(() => {
    const override = quality.renderScaleOverride;
    const value = JSON.stringify({ v: FORMAT_VERSION, preset: quality.preset, ...(override === undefined ? {} : { renderScale: override }) });
    try {
      store.write(value);
    } catch {
      /* the choice is kept in memory only */
    }
  });
}

/** The part of `localStorage` that is used. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** `storage` is a function because merely reading `localStorage` can throw when the browser blocks it; the failure is then handled by the callers. */
export function createStorageStore(storage: () => KeyValueStorage, key: string): PreferenceStore {
  return {
    read: () => storage().getItem(key),
    write: (value) => storage().setItem(key, value),
  };
}
