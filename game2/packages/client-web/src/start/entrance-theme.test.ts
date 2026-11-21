import { describe, expect, it } from 'vitest';
import { ENTRANCE_CSS, STAGE_NAMES, TIPS, installEntranceStyles, stageNameAt, tipAt } from './entrance-theme.js';

interface FakeStyle {
  id: string;
  textContent: string | null;
  remove(): void;
}

/** The few Document members `installEntranceStyles` uses, backed by a plain list of style elements. */
function fakeDocument(): { doc: Document; styles: FakeStyle[] } {
  const styles: FakeStyle[] = [];
  const head = {
    append(style: FakeStyle): void {
      styles.push(style);
    },
  };
  const doc = {
    head,
    documentElement: head,
    getElementById: (id: string) => styles.find((style) => style.id === id) ?? null,
    createElement: (): FakeStyle => {
      const style: FakeStyle = {
        id: '',
        textContent: null,
        remove(): void {
          const at = styles.indexOf(style);
          if (at >= 0) styles.splice(at, 1);
        },
      };
      return style;
    },
  };
  return { doc: doc as unknown as Document, styles };
}

describe('stageNameAt', () => {
  it('names the last stage that has started', () => {
    expect(stageNameAt(0)).toBe('Reaching the shore');
    expect(stageNameAt(0.3)).toBe('Charting the island');
    expect(stageNameAt(0.92)).toBe('Waking the wildlife');
    expect(stageNameAt(1)).toBe('Island ready');
  });

  it('keeps the first stage below 0 and the last above 1', () => {
    expect(stageNameAt(-1)).toBe(STAGE_NAMES[0]?.name);
    expect(stageNameAt(2)).toBe(STAGE_NAMES[STAGE_NAMES.length - 1]?.name);
  });

  it('uses island words, not mission or system terms', () => {
    for (const { name } of STAGE_NAMES) expect(name).not.toMatch(/mission|operation|system|shader|initializ/i);
  });
});

describe('tipAt', () => {
  it('wraps around the list in both directions', () => {
    expect(tipAt(0)).toBe(TIPS[0]);
    expect(tipAt(TIPS.length)).toBe(TIPS[0]);
    expect(tipAt(-1)).toBe(TIPS[TIPS.length - 1]);
  });
});

describe('installEntranceStyles', () => {
  it('adds one stylesheet however often it is called, and the remover takes it out', () => {
    const { doc, styles } = fakeDocument();
    installEntranceStyles(doc);
    const remove = installEntranceStyles(doc);
    expect(styles).toHaveLength(1);
    expect(styles[0]?.textContent).toBe(ENTRANCE_CSS);
    remove();
    expect(styles).toHaveLength(0);
  });

  it('turns motion down under prefers-reduced-motion and hides the corner buttons in the entrance', () => {
    expect(ENTRANCE_CSS).toContain('@media (prefers-reduced-motion: reduce)');
    expect(ENTRANCE_CSS).toContain('.entrance-active .corner-button { display: none; }');
  });
});
