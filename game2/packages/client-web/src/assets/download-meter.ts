/** How a download is going: bytes in, speed over the last few seconds, and the time left at that speed. */
export interface DownloadReading {
  readonly received: number;
  readonly total: number;
  /** Bytes per second over the last few seconds; undefined until enough has been measured. */
  readonly bytesPerSecond: number | undefined;
  /** Seconds left at that speed; undefined while the speed is not known. */
  readonly secondsLeft: number | undefined;
}

export interface DownloadMeter {
  /** `bytes` more arrived. */
  add(bytes: number): DownloadReading;
  read(): DownloadReading;
}

/** Speed is measured over this many milliseconds, so a short stall or burst does not swing the estimate. */
const WINDOW_MS = 4000;
/** Below this much measured time the speed is not shown yet. */
const MIN_MEASURE_MS = 750;

/** Measures a download of `total` bytes. `now` is a millisecond clock (for example `performance.now`). */
export function createDownloadMeter(total: number, now: () => number): DownloadMeter {
  const started = now();
  let received = 0;
  // (time, bytes received so far) samples of the last WINDOW_MS, oldest first.
  const samples: { t: number; bytes: number }[] = [{ t: started, bytes: 0 }];

  const read = (): DownloadReading => {
    const t = now();
    const first = samples[0] ?? { t: started, bytes: 0 };
    const span = t - first.t;
    const bytesPerSecond = span >= MIN_MEASURE_MS && received > first.bytes ? ((received - first.bytes) * 1000) / span : undefined;
    const secondsLeft = bytesPerSecond === undefined ? undefined : Math.max(0, total - received) / bytesPerSecond;
    return { received, total, bytesPerSecond, secondsLeft };
  };

  return {
    add(bytes) {
      received += bytes;
      const t = now();
      samples.push({ t, bytes: received });
      // Keep one sample older than the window, so the window is always fully covered.
      while (samples.length > 2 && (samples[1]?.t ?? t) <= t - WINDOW_MS) samples.shift();
      return read();
    },
    read,
  };
}

/** "12.3 of 45.6 MB, about 18 s left" (or "measuring speed" until it is known). */
export function describeDownload(reading: DownloadReading): string {
  const mb = (bytes: number): string => (bytes / 1e6).toFixed(1);
  const left = reading.secondsLeft;
  const time = left === undefined ? 'measuring speed' : left < 1 ? 'almost done' : left < 60 ? `about ${Math.ceil(left)} s left` : `about ${Math.ceil(left / 60)} min left`;
  return `${mb(reading.received)} of ${mb(reading.total)} MB, ${time}`;
}
