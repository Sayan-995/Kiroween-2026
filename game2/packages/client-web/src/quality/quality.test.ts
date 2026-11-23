import { describe, expect, it } from 'vitest';
import qualityFile from '../../../../config/quality.json';
import { createQualityController } from './quality-controller.js';
import { parseQualityConfig } from './quality-config.js';
import { FIRST_RUN_PRESET, loadQualityPreferences, persistQualityChoice } from './quality-preferences.js';
import type { PreferenceStore } from './quality-preferences.js';
import type { QualityConfig, QualityPresetName } from './quality-config.js';

function config(): QualityConfig {
  const parsed = parseQualityConfig(qualityFile);
  if (!parsed.ok) throw new Error(parsed.error.join('; '));
  return parsed.value;
}

describe('parseQualityConfig', () => {
  it('accepts the shipped config, and High keeps the current look', () => {
    const high = config().presets.high;
    expect(high.renderScale).toBe(1);
    expect(high.shadows).toEqual({ enabled: true, mapSize: 2048, extentMeters: 80, updateEveryFrames: 1, staleMeters: 0.25, treeShadows: true, characterShadows: true });
    expect(high.vegetation).toEqual({ drawDistanceMeters: 72, grassDrawDistanceMeters: 33, grassDensity: 1 });
    expect(high.treeLod).toEqual({ detailedMeters: 25, mediumMeters: 60, farMeters: 240 });
    expect(high.bloom).toBe(true);
    expect(high.water).toBe('full');
    expect(high.anisotropy).toBe(8);
  });

  it('reports an unknown key, a missing preset, a bad range and unordered tree distances', () => {
    const { low, ...rest } = qualityFile.presets;
    const bad = {
      ...qualityFile,
      extra: 1,
      presets: { ...rest, high: { ...rest.high, renderScale: 2, treeLod: { detailedMeters: 60, mediumMeters: 25, farMeters: 240 } } },
    };
    void low;
    const parsed = parseQualityConfig(bad);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      const text = parsed.error.join('\n');
      expect(text).toContain('presets.low');
      expect(text).toContain('presets.high.renderScale');
      expect(text).toContain('mediumMeters must be greater');
      expect(parsed.error.length).toBeGreaterThanOrEqual(4);
    }
  });
});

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

describe('quality preferences', () => {
  it('uses Medium on the first visit and for damaged or unknown data', () => {
    expect(FIRST_RUN_PRESET).toBe('medium');
    expect(loadQualityPreferences(memoryStore(null))).toEqual({ preset: 'medium' });
    for (const bad of ['{', '[]', '{"v":2,"preset":"low"}', '{"v":1,"preset":"ultra"}']) {
      expect(loadQualityPreferences(memoryStore(bad))).toEqual({ preset: 'medium' });
    }
    const failing: PreferenceStore = {
      read: () => {
        throw new Error('blocked');
      },
      write: () => undefined,
    };
    expect(loadQualityPreferences(failing)).toEqual({ preset: 'medium' });
  });

  it('remembers the preset and the own render scale, and a later visit starts from them', () => {
    const store = memoryStore(null);
    const first = createQualityController(config(), FIRST_RUN_PRESET);
    persistQualityChoice(first, store);
    first.set('low');
    first.setRenderScale(0.5);
    const saved = loadQualityPreferences(store);
    expect(saved).toEqual({ preset: 'low', renderScale: 0.5 });
    const second = createQualityController(config(), saved.preset, saved.renderScale);
    expect(second.preset).toBe('low');
    expect(second.renderScale).toBe(0.5);
    first.setRenderScale(undefined);
    expect(loadQualityPreferences(store)).toEqual({ preset: 'low' });
  });

  it('keeps working when the store cannot be written', () => {
    const quality = createQualityController(config(), 'medium');
    persistQualityChoice(quality, {
      read: () => null,
      write: () => {
        throw new Error('full');
      },
    });
    expect(() => quality.set('high')).not.toThrow();
    expect(quality.preset).toBe('high');
  });
});

describe('createQualityController', () => {
  it('starts on the given preset and tells listeners about each change once', () => {
    const quality = createQualityController(config(), 'medium');
    const seen: QualityPresetName[] = [];
    const stop = quality.subscribe((settings, preset) => {
      expect(settings).toBe(quality.settings);
      seen.push(preset);
    });
    expect(quality.preset).toBe('medium');
    quality.set('medium');
    quality.set('high');
    stop();
    quality.set('low');
    expect(seen).toEqual(['high']);
    expect(quality.preset).toBe('low');
    expect(quality.settings.water).toBe('simple');
  });

  it('cycles low, medium, high and back, and keeps a render scale set on its own across presets', () => {
    const quality = createQualityController(config(), 'high');
    let calls = 0;
    quality.subscribe(() => {
      calls += 1;
    });
    expect(quality.renderScale).toBe(1);
    quality.cycle();
    expect(quality.preset).toBe('low');
    expect(quality.renderScale).toBe(0.67);
    quality.setRenderScale(0.5);
    quality.setRenderScale(0.5);
    quality.set('high');
    expect(quality.renderScale).toBe(0.5);
    quality.setRenderScale(undefined);
    expect(quality.renderScale).toBe(1);
    expect(calls).toBe(4);
  });

  it('draws with the held preset and scale without changing the choice, and goes back on release', () => {
    const store = memoryStore(null);
    const quality = createQualityController(config(), 'low', 0.5);
    persistQualityChoice(quality, store);
    const release = quality.hold('high', 1);
    expect(quality.held).toBe(true);
    expect(quality.settings).toEqual(config().presets.high);
    expect(quality.renderScale).toBe(1);
    expect(quality.preset).toBe('low');
    quality.set('medium');
    expect(quality.settings.bloom).toBe(true);
    expect(quality.settings.shadows.mapSize).toBe(2048);
    expect(loadQualityPreferences(store)).toEqual({ preset: 'medium', renderScale: 0.5 });
    release();
    release();
    expect(quality.held).toBe(false);
    expect(quality.preset).toBe('medium');
    expect(quality.renderScale).toBe(0.5);
    expect(quality.settings.shadows.mapSize).toBe(1024);
  });

  it('keeps separate state per controller', () => {
    const a = createQualityController(config(), 'low');
    const b = createQualityController(config(), 'high');
    a.set('medium');
    expect(b.preset).toBe('high');
  });
});
