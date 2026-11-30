import { describe, expect, it } from 'vitest';
import { formMeter } from './form-timer.js';

describe('formMeter', () => {
  it('empties while the animal form lasts', () => {
    expect(formMeter({ kind: 'active', form: 'eagle', secondsLeft: 30, totalSeconds: 30 })).toEqual({ fill: 1, look: 'draining' });
    expect(formMeter({ kind: 'active', form: 'eagle', secondsLeft: 7.5, totalSeconds: 30 })).toEqual({ fill: 0.25, look: 'draining' });
    expect(formMeter({ kind: 'active', form: 'eagle', secondsLeft: -1, totalSeconds: 30 }).fill).toBe(0);
  });

  it('refills during the cooldown and is full when ready', () => {
    expect(formMeter({ kind: 'cooldown', secondsLeft: 15, totalSeconds: 15 })).toEqual({ fill: 0, look: 'refilling' });
    expect(formMeter({ kind: 'cooldown', secondsLeft: 5, totalSeconds: 20 })).toEqual({ fill: 0.75, look: 'refilling' });
    expect(formMeter({ kind: 'ready', form: 'eagle' })).toEqual({ fill: 1, look: 'ready' });
  });

  it('stays in 0..1 for odd numbers and shows a full, dim bar when no form can be taken', () => {
    expect(formMeter({ kind: 'cooldown', secondsLeft: 40, totalSeconds: 15 }).fill).toBe(0);
    expect(formMeter({ kind: 'cooldown', secondsLeft: 3, totalSeconds: 0 }).fill).toBe(1);
    expect(formMeter({ kind: 'active', form: 'eagle', secondsLeft: Number.NaN, totalSeconds: 30 }).fill).toBe(0);
    expect(formMeter({ kind: 'hidden' })).toEqual({ fill: 1, look: 'off' });
  });
});