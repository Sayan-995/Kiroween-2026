import { describe, expect, it } from 'vitest';
import { createFormClock } from './form-clock.js';

const limits = { maxFormMs: 30_000, formCooldownMs: 15_000 };

describe('createFormClock', () => {
  it('is ready at first and counts the animal form down from the change', () => {
    const clock = createFormClock(limits);
    clock.observe('soldier', 0);
    expect(clock.state(0, 'eagle')).toEqual({ kind: 'ready', form: 'eagle' });
    expect(clock.waitMs(0)).toBe(0);
    clock.observe('eagle', 1000);
    expect(clock.state(11_000, 'eagle')).toEqual({ kind: 'active', form: 'eagle', secondsLeft: 20, totalSeconds: 30 });
    expect(clock.expired(30_999)).toBe(false);
    expect(clock.expired(31_000)).toBe(true);
  });

  it('starts the cooldown when the form ends early, and at the limit when the return comes late', () => {
    const early = createFormClock(limits);
    early.observe('eagle', 0);
    early.observe('soldier', 10_000);
    expect(early.state(10_000, 'eagle')).toEqual({ kind: 'cooldown', secondsLeft: 15, totalSeconds: 15 });
    expect(early.waitMs(20_000)).toBe(5000);
    expect(early.state(25_000, 'eagle')).toEqual({ kind: 'ready', form: 'eagle' });

    const late = createFormClock(limits);
    late.observe('eagle', 0);
    late.observe('soldier', 30_400);
    expect(late.waitMs(30_400)).toBe(14_600);
  });

  it('has nothing to show without an animal', () => {
    expect(createFormClock(limits).state(0, undefined)).toEqual({ kind: 'hidden' });
  });

  it('never asks for a wait longer than the cooldown, and never one while in an animal form', () => {
    const times = [0, 1, 999, 15_000, 29_999, 30_000, 30_001, 45_000, 100_000];
    for (const start of times) {
      for (const held of times) {
        for (const later of times) {
          const clock = createFormClock(limits);
          clock.observe('eagle', start);
          expect(clock.waitMs(start + held)).toBe(0);
          clock.observe('soldier', start + held);
          const wait = clock.waitMs(start + held + later);
          expect(wait).toBeGreaterThanOrEqual(0);
          expect(wait).toBeLessThanOrEqual(limits.formCooldownMs);
        }
      }
    }
  });
});