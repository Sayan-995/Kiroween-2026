import type { Clock, LogicalTime } from "@syncengine/contracts";

function assertTime(value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${what} must be a non-negative safe integer, got ${String(value)}`);
  }
}

/**
 * Controllable logical clock for tests. Time only moves when the test says so,
 * and never reads the wall clock. Each instance holds its own state.
 */
export class FakeClock implements Clock {
  private current: LogicalTime;

  constructor(start: LogicalTime = 0) {
    assertTime(start, "start");
    this.current = start;
  }

  now(): LogicalTime {
    return this.current;
  }

  /** Moves time forward by `delta` and returns the new time. */
  advance(delta: number): LogicalTime {
    assertTime(delta, "delta");
    const next = this.current + delta;
    assertTime(next, "resulting time");
    this.current = next;
    return next;
  }

  /** Sets time to `time`. Moving backwards is rejected so logical time stays monotonic. */
  set(time: LogicalTime): LogicalTime {
    assertTime(time, "time");
    if (time < this.current) {
      throw new RangeError(`cannot move clock backwards from ${this.current} to ${time}`);
    }
    this.current = time;
    return time;
  }
}
