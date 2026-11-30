import { describe, expect, it } from 'vitest';
import { createVolumeControl, loadVolume, persistVolume } from './volume.js';
import type { PreferenceStore } from '../quality/quality-preferences.js';

function memoryStore(initial: string | null): PreferenceStore & { value: string | null } {
  const store = {
    value: initial,
    read: (): string | null => store.value,
    write: (value: string): void => {
      store.value = value;
    },
  };
  return store;
}

describe('volume', () => {
  it('keeps the value between 0 and 1 and tells listeners about real changes only', () => {
    const control = createVolumeControl(2);
    expect(control.volume).toBe(1);
    const seen: number[] = [];
    control.subscribe((v) => seen.push(v));
    control.set(1);
    control.set(0.4);
    control.set(-3);
    expect(seen).toEqual([0.4, 0]);
  });

  it('saves each change and a later visit reads it back; bad data gives the fallback', () => {
    const store = memoryStore(null);
    expect(loadVolume(store, 0.8)).toBe(0.8);
    const control = createVolumeControl(0.8);
    persistVolume(control, store);
    control.set(0.35);
    expect(loadVolume(store, 0.8)).toBe(0.35);
    for (const bad of ['{', '[]', '{"v":2,"volume":0.1}', '{"v":1,"volume":"x"}']) expect(loadVolume(memoryStore(bad), 0.8)).toBe(0.8);
    const failing: PreferenceStore = {
      read: () => {
        throw new Error('blocked');
      },
      write: () => {
        throw new Error('blocked');
      },
    };
    expect(loadVolume(failing, 0.8)).toBe(0.8);
    persistVolume(control, failing);
    expect(() => control.set(0.5)).not.toThrow();
  });
});