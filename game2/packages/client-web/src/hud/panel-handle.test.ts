import { describe, expect, it } from 'vitest';
import { createPanelState } from './panel-handle.js';

describe('createPanelState', () => {
  it('lets one panel close another before it is shown, and the closed one reports it', () => {
    const shown: string[] = [];
    const settings = createPanelState(() => shown.push('settings'), () => shown.push('-settings'));
    const credits = createPanelState(() => shown.push('credits'), () => shown.push('-credits'));
    settings.onOpen(() => credits.close());
    credits.onOpen(() => settings.close());
    let creditsClosed = 0;
    credits.onClose(() => void (creditsClosed += 1));
    credits.open();
    settings.open();
    expect(credits.isOpen).toBe(false);
    expect(settings.isOpen).toBe(true);
    expect(creditsClosed).toBe(1);
    credits.open();
    expect(settings.isOpen).toBe(false);
    expect(shown).toEqual(['credits', '-credits', 'settings', '-settings', 'credits']);
  });
});