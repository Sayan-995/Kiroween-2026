import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GAME_TITLE, THEME } from './entrance-theme.js';

const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

describe('index.html stays in sync with the Theme', () => {
  it('uses the game title as the page title', () => {
    expect(html).toContain(`<title>${GAME_TITLE}</title>`);
  });

  it('paints the page with the sea colour before any script runs', () => {
    expect(html).toMatch(new RegExp(`html, body \\{[^}]*background: ${THEME.colors.sea};`));
  });

  it('uses the sea colour as the browser theme colour', () => {
    expect(html).toContain(`<meta name="theme-color" content="${THEME.colors.sea}" />`);
  });
});
