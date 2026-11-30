import type { PreferenceStore } from '../quality/quality-preferences.js';

export type VolumeListener = (volume: number) => void;

/** The loudness of every sound, from 0 to 1, chosen in Settings. Listeners hear each change. */
export interface VolumeControl {
  readonly volume: number;
  /** Sets the loudness (kept between 0 and 1). The same value again does nothing. */
  set(volume: number): void;
  /** Calls `listener` after each change (not at registration). Returns a function that removes it. */
  subscribe(listener: VolumeListener): () => void;
}

const clampVolume = (volume: number): number => (Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0);

export function createVolumeControl(initial: number): VolumeControl {
  let volume = clampVolume(initial);
  const listeners = new Set<VolumeListener>();
  return {
    get volume(): number {
      return volume;
    },
    set(next): void {
      const clamped = clampVolume(next);
      if (clamped === volume) return;
      volume = clamped;
      for (const listener of [...listeners]) listener(volume);
    },
    subscribe(listener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

const FORMAT_VERSION = 1;

/** Reads the saved loudness. Missing, damaged or unknown data gives `fallback`. */
export function loadVolume(store: PreferenceStore, fallback: number): number {
  try {
    const raw = store.read();
    if (raw === null) return clampVolume(fallback);
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) return clampVolume(fallback);
    const record = data as Record<string, unknown>;
    if (record.v !== FORMAT_VERSION || typeof record.volume !== 'number') return clampVolume(fallback);
    return clampVolume(record.volume);
  } catch {
    return clampVolume(fallback);
  }
}

/** Saves the loudness each time it changes. A store that fails is ignored: the value then lasts for this visit only. */
export function persistVolume(control: VolumeControl, store: PreferenceStore): () => void {
  return control.subscribe((volume) => {
    try {
      store.write(JSON.stringify({ v: FORMAT_VERSION, volume }));
    } catch {
      /* kept in memory only */
    }
  });
}