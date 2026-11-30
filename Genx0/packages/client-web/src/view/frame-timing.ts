import type { Clock } from '@game2/contracts';

/** The parts of `EXT_disjoint_timer_query_webgl2` that are used. */
export interface TimerQueryExtension {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

/** The parts of a WebGL2 context that the GPU timer needs. A real `WebGL2RenderingContext` fits. */
export interface TimerGl {
  readonly QUERY_RESULT: number;
  readonly QUERY_RESULT_AVAILABLE: number;
  getExtension(name: string): unknown;
  getParameter(parameter: number): unknown;
  createQuery(): unknown;
  deleteQuery(query: unknown): void;
  beginQuery(target: number, query: unknown): void;
  endQuery(target: number): void;
  getQueryParameter(query: unknown, parameter: number): unknown;
}

export type GpuTimingSource = 'timer-query' | 'unavailable';

export type FrameLimit = 'cpu' | 'gpu' | 'gpu-or-display' | 'within-budget';

/** What the timer measured. The fields are replaced in place by `refresh`, so keep the object and read it again. */
export interface FrameTimingSummary {
  /** Where the GPU figure comes from. Without the extension `gpuMs` stays 0 and the CPU figure is all there is. */
  gpuSource: GpuTimingSource;
  /** Smoothed time the GPU spent on the frame, in ms (0 when `gpuSource` is 'unavailable'). */
  gpuMs: number;
  /** Smoothed time from the start of the frame callback until the draw calls were submitted, in ms. */
  cpuMs: number;
  /** Average time between frames, in ms. */
  frameMs: number;
  /** Frame rate that matches the average of the slowest 1% of recent frames. */
  onePercentLowFps: number;
  /** Number of recent frames the figures are based on. */
  samples: number;
  /** A reading of which side limits the frame rate. */
  limit: FrameLimit;
}

export interface FrameTimer {
  /** Call once at the start of each drawn frame. Records the time since the previous one. */
  beginFrame(): void;
  /** Call just before the first draw call of the frame. Starts the GPU query when the extension exists. */
  beginRender(): void;
  /** Call just after the last draw call. Records the CPU time and ends the GPU query. */
  endRender(): void;
  /** Recomputes the summary (sorts the recent frame times). Call it a few times a second, not every frame. */
  refresh(): FrameTimingSummary;
  readonly summary: FrameTimingSummary;
  dispose(): void;
}

export interface FrameTimerOptions {
  readonly clock: Clock;
  /** The WebGL2 context, or null when there is none (then only CPU time is measured). */
  readonly gl: TimerGl | null;
  /** How many recent frames the 1% low is taken from. */
  readonly window?: number;
  /** How many GPU queries may be waiting for a result at the same time. */
  readonly queryPoolSize?: number;
}

const DEFAULT_WINDOW = 600;
const DEFAULT_QUERY_POOL = 4;
/** Longer gaps than this are a hidden tab or a pause, not a frame. */
const MAX_FRAME_MS = 1000;
const SMOOTHING = 0.1;
const NANOSECONDS_PER_MS = 1e6;
/** A side that uses this share of the frame interval is called the limit. */
const LIMIT_SHARE = 0.8;
const BUDGET_FRAME_MS = 1000 / 58;

interface QuerySlot {
  readonly query: unknown;
  pending: boolean;
}

/** Measures GPU time with a timer query when the browser offers one, CPU time and frame intervals always. Nothing is allocated per frame. */
export function createFrameTimer(options: FrameTimerOptions): FrameTimer {
  const { clock, gl } = options;
  const size = Math.max(10, Math.floor(options.window ?? DEFAULT_WINDOW));
  const poolSize = Math.max(1, Math.floor(options.queryPoolSize ?? DEFAULT_QUERY_POOL));

  const extension = gl === null ? null : (gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerQueryExtension | null);
  const slots: QuerySlot[] = [];
  if (gl !== null && extension !== null) {
    for (let i = 0; i < poolSize; i += 1) slots.push({ query: gl.createQuery(), pending: false });
  }

  const intervals = new Float32Array(size);
  const scratch = new Float32Array(size);
  let written = 0;
  let head = 0;
  let frameStart = 0;
  let previousStart = -1;
  let cpuMs = 0;
  let gpuMs = 0;
  let haveGpu = false;
  let haveCpu = false;
  let nextSlot = 0;
  let active: QuerySlot | null = null;

  const summary: FrameTimingSummary = {
    gpuSource: extension === null ? 'unavailable' : 'timer-query',
    gpuMs: 0,
    cpuMs: 0,
    frameMs: 0,
    onePercentLowFps: 0,
    samples: 0,
    limit: 'within-budget',
  };

  /** Reads back finished queries, oldest first. A disjoint event (for example a GPU reset) makes the results meaningless, so they are dropped. */
  const collect = (): void => {
    if (gl === null || extension === null) return;
    const disjoint = gl.getParameter(extension.GPU_DISJOINT_EXT) === true;
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[(nextSlot + i) % slots.length];
      if (slot === undefined || !slot.pending || slot === active) continue;
      if (gl.getQueryParameter(slot.query, gl.QUERY_RESULT_AVAILABLE) !== true) continue;
      slot.pending = false;
      if (disjoint) continue;
      const nanoseconds = gl.getQueryParameter(slot.query, gl.QUERY_RESULT);
      if (typeof nanoseconds !== 'number') continue;
      const ms = nanoseconds / NANOSECONDS_PER_MS;
      gpuMs = haveGpu ? gpuMs + (ms - gpuMs) * SMOOTHING : ms;
      haveGpu = true;
    }
  };

  return {
    beginFrame(): void {
      frameStart = clock.nowMs();
      if (previousStart >= 0) {
        const interval = frameStart - previousStart;
        if (interval > 0 && interval <= MAX_FRAME_MS) {
          intervals[head] = interval;
          head = (head + 1) % size;
          if (written < size) written += 1;
        }
      }
      previousStart = frameStart;
    },
    beginRender(): void {
      if (gl === null || extension === null) return;
      collect();
      // Every query is still waiting for its result: skip this frame instead of stalling.
      for (let i = 0; i < slots.length; i += 1) {
        const slot = slots[(nextSlot + i) % slots.length];
        if (slot === undefined || slot.pending) continue;
        nextSlot = (nextSlot + i + 1) % slots.length;
        gl.beginQuery(extension.TIME_ELAPSED_EXT, slot.query);
        slot.pending = true;
        active = slot;
        return;
      }
    },
    endRender(): void {
      const ms = clock.nowMs() - frameStart;
      if (ms >= 0) {
        cpuMs = haveCpu ? cpuMs + (ms - cpuMs) * SMOOTHING : ms;
        haveCpu = true;
      }
      if (gl !== null && extension !== null && active !== null) {
        gl.endQuery(extension.TIME_ELAPSED_EXT);
        active = null;
      }
    },
    refresh(): FrameTimingSummary {
      summary.cpuMs = cpuMs;
      summary.gpuMs = haveGpu ? gpuMs : 0;
      summary.samples = written;
      if (written === 0) return summary;

      let total = 0;
      for (let i = 0; i < written; i += 1) {
        const value = intervals[i] ?? 0;
        scratch[i] = value;
        total += value;
      }
      const sorted = scratch.subarray(0, written);
      sorted.sort();
      const worst = Math.max(1, Math.ceil(written / 100));
      let worstTotal = 0;
      for (let i = written - worst; i < written; i += 1) worstTotal += sorted[i] ?? 0;
      const frameMs = total / written;
      summary.frameMs = frameMs;
      summary.onePercentLowFps = worstTotal > 0 ? 1000 / (worstTotal / worst) : 0;

      if (cpuMs >= frameMs * LIMIT_SHARE) summary.limit = 'cpu';
      else if (haveGpu && gpuMs >= frameMs * LIMIT_SHARE) summary.limit = 'gpu';
      else if (frameMs > BUDGET_FRAME_MS) summary.limit = haveGpu ? 'within-budget' : 'gpu-or-display';
      else summary.limit = 'within-budget';
      return summary;
    },
    summary,
    dispose(): void {
      if (gl === null) return;
      if (active !== null && extension !== null) gl.endQuery(extension.TIME_ELAPSED_EXT);
      active = null;
      for (const slot of slots) gl.deleteQuery(slot.query);
      slots.length = 0;
    },
  };
}

const LIMIT_TEXT: Readonly<Record<FrameLimit, string>> = {
  cpu: 'CPU bound (JS, draw-call submission)',
  gpu: 'GPU bound (fill rate, shaders or memory bandwidth)',
  'gpu-or-display': 'not CPU bound; GPU or display limits (no GPU timer)',
  'within-budget': 'no limit found',
};

/** Lines for the debug panel. Allocates, so call it only when the panel text is rebuilt. */
export function formatFrameTiming(summary: FrameTimingSummary): string[] {
  const gpu = summary.gpuSource === 'unavailable' ? 'n/a (no timer query; CPU time only)' : `${summary.gpuMs.toFixed(1)} ms`;
  return [
    `frame    cpu ${summary.cpuMs.toFixed(1)} ms   gpu ${gpu}   avg ${summary.frameMs.toFixed(1)} ms`,
    `1% low   ${summary.onePercentLowFps.toFixed(0)} fps (${summary.samples} frames)   ${LIMIT_TEXT[summary.limit]}`,
  ];
}
