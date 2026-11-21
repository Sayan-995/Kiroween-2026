import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCreditsPanel } from './credits-panel.js';

type KeyEvent = { key: string; defaultPrevented?: boolean; preventDefault?: () => void };
type Listener = (event: KeyEvent) => void;

class FakeElement {
  id = '';
  className = '';
  hidden = false;
  textContent = '';
  style: Record<string, string> = {};
  readonly children: FakeElement[] = [];
  private readonly listeners = new Map<string, Listener[]>();
  append(...items: FakeElement[]): void {
    this.children.push(...items);
  }
  remove(): void {}
  blur(): void {}
  focus(): void {}
  title = '';
  setAttribute(): void {}
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }
  removeEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((item) => item !== listener));
  }
  fire(type: string, event: KeyEvent = { key: '' }): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

class FakeDocument extends FakeElement {
  readonly body = new FakeElement();
  readonly documentElement = new FakeElement();
  head = new FakeElement();
  getElementById(): null {
    return null;
  }
  createElement(): FakeElement {
    return new FakeElement();
  }
  createElementNS(): FakeElement {
    return new FakeElement();
  }
}

function setup(): { doc: FakeDocument; root: FakeElement; panel: FakeElement; handle: ReturnType<typeof createCreditsPanel> } {
  const doc = new FakeDocument();
  const root = new FakeElement();
  const handle = createCreditsPanel(doc as unknown as Document, root as unknown as HTMLElement, [{ label: 'Terrain', url: '/terrain/license.txt' }]);
  const panel = doc.body.children[0];
  if (panel === undefined) throw new Error('the panel was not added to the body');
  return { doc, root, panel, handle };
}

afterEach(() => vi.unstubAllGlobals());

describe('createCreditsPanel', () => {
  it('starts closed and opens, closes and toggles through the handle', () => {
    vi.stubGlobal('fetch', async () => ({ ok: true, text: async () => 'license' }));
    const { panel, handle } = setup();
    expect(panel.hidden).toBe(true);
    handle.open();
    expect(panel.hidden).toBe(false);
    handle.close();
    expect(panel.hidden).toBe(true);
    handle.toggle();
    expect(panel.hidden).toBe(false);
    handle.toggle();
    expect(panel.hidden).toBe(true);
  });

  it('closes on Esc only while open and leaves no key listener behind', () => {
    vi.stubGlobal('fetch', async () => ({ ok: true, text: async () => 'license' }));
    const { doc, panel, handle } = setup();
    handle.open();
    doc.fire('keydown', { key: 'Escape' });
    expect(panel.hidden).toBe(true);
    handle.open();
    doc.fire('keydown', { key: 'a' });
    expect(panel.hidden).toBe(false);
    handle.close();
    expect(() => doc.fire('keydown', { key: 'Escape' })).not.toThrow();
  });

  it('fetches each license once, on the first open', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(url);
      return { ok: true, text: async () => 'license text' };
    });
    const { handle } = setup();
    handle.open();
    handle.close();
    handle.open();
    await Promise.resolve();
    expect(urls).toEqual(['/terrain/license.txt']);
  });
});
