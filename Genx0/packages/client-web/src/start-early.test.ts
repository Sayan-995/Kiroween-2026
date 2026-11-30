import { afterEach, describe, expect, it } from 'vitest';
import { holdMessages, startEarly } from './start-early.js';
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (cause: Error) => void } {
  let resolve!: (value: T) => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const unhandled: unknown[] = [];
const onUnhandled = (cause: unknown): void => {
  unhandled.push(cause);
};
afterEach(() => {
  process.off('unhandledRejection', onUnhandled);
  unhandled.length = 0;
});
describe('startEarly', () => {
  it('starts every download before the first one resolves, and the results are awaited in order', async () => {
    const started: string[] = [];
    const terrain = deferred<string>();
    const trees = deferred<string>();
    const first = startEarly(() => {
      started.push('terrain');
      return terrain.promise;
    });
    const second = startEarly(() => {
      started.push('trees');
      return trees.promise;
    });
    expect(started).toEqual(['terrain', 'trees']);
    trees.resolve('trees done');
    terrain.resolve('terrain done');
    expect(await first).toBe('terrain done');
    expect(await second).toBe('trees done');
  });
  it('a failed download throws where it is awaited and does not stop the others', async () => {
    const failing = startEarly(() => Promise.reject(new Error('HTTP 404')));
    const other = startEarly(() => Promise.resolve('ok'));
    await expect(failing).rejects.toThrow('HTTP 404');
    expect(await other).toBe('ok');
  });
  it('a loader that throws before returning a promise becomes a rejected promise', async () => {
    const failing = startEarly((): Promise<string> => {
      throw new Error('bad url');
    });
    await expect(failing).rejects.toThrow('bad url');
  });
  it('a failed download whose result is never used is not an unhandled rejection', async () => {
    process.on('unhandledRejection', onUnhandled);
    startEarly(() => Promise.reject(new Error('never awaited')));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(unhandled).toEqual([]);
  });
});
describe('holdMessages', () => {
  it('passes held messages on in order at release, and later ones directly', () => {
    const out: string[] = [];
    const held = holdMessages((message) => out.push(message));
    held.write('a');
    held.write('b');
    expect(out).toEqual([]);
    out.push('earlier part');
    held.release();
    held.write('c');
    expect(out).toEqual(['earlier part', 'a', 'b', 'c']);
  });
});
