import { describe, expect, it } from 'vitest';
import { waterSimpleOf } from './environment.js';
import type { QualitySettings } from '../../quality/quality-config.js';

describe('waterSimpleOf', () => {
  it('is 1 for the simple water and 0 for the full water or no preset', () => {
    expect(waterSimpleOf({ water: 'simple' } as QualitySettings)).toBe(1);
    expect(waterSimpleOf({ water: 'full' } as QualitySettings)).toBe(0);
    expect(waterSimpleOf(undefined)).toBe(0);
  });
});
