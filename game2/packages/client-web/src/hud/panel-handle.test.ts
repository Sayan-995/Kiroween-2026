import { describe, expect, it } from 'vitest';
import { panelHandleOf } from './panel-handle.js';

describe('panelHandleOf', () => {
  it('forwards the calls to a panel that offers them', () => {
    const calls: string[] = [];
    const handle = panelHandleOf({ open: () => void calls.push('open'), close: () => void calls.push('close'), toggle: () => void calls.push('toggle') });
    handle.open();
    handle.toggle();
    handle.close();
    expect(calls).toEqual(['open', 'toggle', 'close']);
  });

  it('gives a handle that does nothing for a panel without one', () => {
    const handle = panelHandleOf(undefined);
    expect(() => {
      handle.open();
      handle.close();
      handle.toggle();
    }).not.toThrow();
  });
});
