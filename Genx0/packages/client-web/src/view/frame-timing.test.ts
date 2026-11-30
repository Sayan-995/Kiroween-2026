import { describe, expect, it } from 'vitest';
import { createFrameTimer, formatFrameTiming } from './frame-timing.js';
import type { TimerGl } from './frame-timing.js';

/** A clock the test moves by hand. */
function manualClock(): { nowMs(): number; advance(ms: number): void } {
  let now = 0;
  return { nowMs: () => now, advance: (ms: number) => void (now += ms) };
}

/** A context whose queries finish when the test says so. */
function fakeGl(withExtension: boolean): TimerGl & { finish(nanoseconds: number): void; disjoint: boolean; active: number } {
  const results = new Map<number, number>();
  let created = 0;
  let current = -1;
  const state = { disjoint: false, active: 0 };
  const gl = {
    QUERY_RESULT: 1,
    QUERY_RESULT_AVAILABLE: 2,
    getExtension: (name: string) => (withExtension && name === 'EXT_disjoint_timer_query_webgl2' ? { TIME_ELAPSED_EXT: 10, GPU_DISJOINT_EXT: 11 } : null),
    getParameter: () => state.disjoint,
    createQuery: () => created++,
    deleteQuery: () => undefined,
    beginQuery: (_target: number, query: unknown) => {
      current = query as number;
      state.active += 1;
    },
    endQuery: () => {
      state.active -= 1;
    },
    getQueryParameter: (query: unknown, parameter: number) => (parameter === 2 ? results.has(query as number) : results.get(query as number)),
    finish: (nanoseconds: number) => void results.set(current, nanoseconds),
    get disjoint() {
      return state.disjoint;
    },
    set disjoint(value: boolean) {
      state.disjoint = value;
    },
    get active() {
      return state.active;
    },
  };
  return gl;
}

describe('frame timer', () => {
  it('measures CPU time and the 1% low without a timer query', () => {
    const clock = manualClock();
    const timer = createFrameTimer({ clock, gl: fakeGl(false), window: 200 });
    for (let i = 0; i < 200; i += 1) {
      timer.beginFrame();
      timer.beginRender();
      clock.advance(4);
      timer.endRender();
      clock.advance(i === 100 ? 96 : 20); // 24 ms frames, and one of 100 ms in the middle
    }
    const summary = timer.refresh();
    expect(summary.gpuSource).toBe('unavailable');
    expect(summary.cpuMs).toBeCloseTo(4, 5);
    // The worst 2 of 199 intervals: the 100 ms frame and a 24 ms one, so the average of the worst 1% is 62 ms.
    expect(summary.onePercentLowFps).toBeGreaterThan(10);
    expect(summary.onePercentLowFps).toBeLessThan(20);
    expect(summary.limit).toBe('gpu-or-display');
    expect(formatFrameTiming(summary).join('\n')).toContain('n/a');
  });

  it('reads GPU time from timer queries, one frame late, and drops disjoint results', () => {
    const clock = manualClock();
    const gl = fakeGl(true);
    const timer = createFrameTimer({ clock, gl, window: 50 });
    const frame = (nanoseconds: number): void => {
      timer.beginFrame();
      timer.beginRender();
      clock.advance(2);
      timer.endRender();
      gl.finish(nanoseconds);
      clock.advance(14);
    };
    frame(10e6);
    frame(10e6);
    expect(timer.refresh().gpuSource).toBe('timer-query');
    expect(timer.summary.gpuMs).toBeCloseTo(10, 5);
    expect(gl.active).toBe(0);

    gl.disjoint = true;
    frame(900e6);
    frame(900e6);
    frame(15e6);
    expect(timer.refresh().gpuMs).toBeCloseTo(10, 5);
    gl.disjoint = false;

    for (let i = 0; i < 20; i += 1) frame(15e6);
    const summary = timer.refresh();
    expect(summary.gpuMs).toBeGreaterThan(10);
    expect(summary.limit).toBe('gpu');
  });

  it('calls the frame CPU bound when submission takes most of the interval', () => {
    const clock = manualClock();
    const timer = createFrameTimer({ clock, gl: null });
    for (let i = 0; i < 30; i += 1) {
      timer.beginFrame();
      timer.beginRender();
      clock.advance(30);
      timer.endRender();
      clock.advance(3);
    }
    expect(timer.refresh().limit).toBe('cpu');
  });
});
