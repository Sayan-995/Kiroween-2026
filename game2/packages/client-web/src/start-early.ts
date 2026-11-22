/**
 * Starts `start` now and returns its promise, to be awaited later where its result is used.
 * Awaiting the promise still throws the error of a failed start; a promise that is never awaited (because an earlier step
 * failed and its result is not needed) is not reported as an unhandled rejection.
 */
export function startEarly<T>(start: () => Promise<T>): Promise<T> {
  let promise: Promise<T>;
  try {
    promise = start();
  } catch (cause) {
    promise = Promise.reject(cause instanceof Error ? cause : new Error(String(cause)));
  }
  promise.catch(() => undefined);
  return promise;
}
/**
 * Holds messages until `release()`, then passes them on in the order they came, and every later message directly.
 * A part that loads early keeps its warnings in the place they had when it loaded in turn.
 */
export function holdMessages(output: (message: string) => void): { readonly write: (message: string) => void; release(): void } {
  let held: string[] | undefined = [];
  return {
    write(message: string): void {
      if (held === undefined) output(message);
      else held.push(message);
    },
    release(): void {
      const messages = held ?? [];
      held = undefined;
      for (const message of messages) output(message);
    },
  };
}
