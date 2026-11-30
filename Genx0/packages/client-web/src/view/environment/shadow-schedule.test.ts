import { describe, expect, it } from 'vitest';
import { createShadowSchedule } from './shadow-schedule.js';

describe('createShadowSchedule', () => {
  it('draws on the first frame and then every N frames while nothing moves', () => {
    const schedule = createShadowSchedule(3, 0.25);
    const frames = Array.from({ length: 7 }, () => schedule.due(0, 0, 0, 0, 1, 0));
    expect(frames).toEqual([true, false, false, true, false, false, true]);
  });

  it('draws every frame with an interval of 1', () => {
    const schedule = createShadowSchedule(1, 0.25);
    expect([schedule.due(0, 0, 0, 0, 1, 0), schedule.due(0, 0, 0, 0, 1, 0), schedule.due(0, 0, 0, 0, 1, 0)]).toEqual([true, true, true]);
  });

  it('draws at once when the area has moved the stale distance, and measures from the last draw', () => {
    const schedule = createShadowSchedule(10, 1);
    expect(schedule.due(0, 0, 0, 0, 1, 0)).toBe(true);
    expect(schedule.due(0.6, 0, 0, 0, 1, 0)).toBe(false);
    expect(schedule.due(1.1, 0, 0, 0, 1, 0)).toBe(true);
    expect(schedule.due(1.5, 0, 0, 0, 1, 0)).toBe(false);
  });

  it('draws at once when the sun moves', () => {
    const schedule = createShadowSchedule(10, 1);
    schedule.due(0, 0, 0, 0, 1, 0);
    expect(schedule.due(0, 0, 0, 0, 1, 0)).toBe(false);
    expect(schedule.due(0, 0, 0, 0.1, 0.99, 0)).toBe(true);
  });

  it('draws at once after invalidate and after a change of settings to a shorter interval', () => {
    const schedule = createShadowSchedule(10, 1);
    schedule.due(0, 0, 0, 0, 1, 0);
    schedule.invalidate();
    expect(schedule.due(0, 0, 0, 0, 1, 0)).toBe(true);
    schedule.configure(2, 1);
    expect(schedule.due(0, 0, 0, 0, 1, 0)).toBe(false);
    expect(schedule.due(0, 0, 0, 0, 1, 0)).toBe(true);
  });

  it('never lets the drawn map get older than the interval or further away than the stale distance', () => {
    for (const interval of [1, 2, 3, 8]) {
      for (const stale of [0.05, 0.25, 2]) {
        const schedule = createShadowSchedule(interval, stale);
        let x = 0;
        let drawnAt = 0;
        let age = 0;
        for (let frame = 0; frame < 200; frame += 1) {
          // A walk that speeds up, slows down and stops.
          x += 0.4 * Math.max(0, Math.sin(frame / 15));
          age += 1;
          if (schedule.due(x, 0, 0, 0, 1, 0)) {
            drawnAt = x;
            age = 0;
          }
          expect(age).toBeLessThan(interval);
          expect(Math.abs(x - drawnAt)).toBeLessThan(stale);
        }
      }
    }
  });
});