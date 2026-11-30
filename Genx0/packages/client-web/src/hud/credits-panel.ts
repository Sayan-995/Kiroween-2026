import { createCloseButton, createIcon, installEntranceStyles } from '../start/entrance-theme.js';
import { createPanelState } from './panel-handle.js';
import type { PanelHandle } from './panel-handle.js';

export interface LicenseSource {
  readonly label: string;
  readonly url: string;
}

/**
 * A Credits button and a panel that shows each license text exactly as it is in its `license.txt`.
 * The panel is added to the page body so it stays above the entrance screens. The close button and Esc go back.
 */
export function createCreditsPanel(doc: Document, root: HTMLElement, sources: readonly LicenseSource[]): PanelHandle {
  installEntranceStyles(doc);
  const button = doc.createElement('button');
  // Credits are on Home; in a game this plain button is for the debug view (F3).
  button.className = 'corner-button hud-debug-only';
  button.textContent = 'Credits';
  button.style.cssText = 'position:absolute;bottom:8px;right:8px;font:12px system-ui,sans-serif;padding:4px 10px;';

  const panel = doc.createElement('div');
  panel.id = 'credits-panel';
  panel.className = 'ent-panel ent-plate ent-panel-side ent-panel-scroll';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Credits');

  const head = doc.createElement('div');
  head.className = 'ent-panel-head';
  const tab = doc.createElement('h2');
  tab.className = 'ent-panel-tab';
  tab.style.margin = '0';
  const tabText = doc.createElement('span');
  tabText.textContent = 'Credits';
  tab.append(createIcon(doc, 'users'), tabText);
  const close = createCloseButton(doc, 'credits-close', 'Back');
  head.append(tab, close);

  const text = doc.createElement('pre');
  text.className = 'ent-credits-text';
  text.textContent = 'Loading credits...';
  panel.append(head, text);
  let loaded = false;

  const load = async (): Promise<string> => {
    const parts = await Promise.all(
      sources.map(async ({ label, url }) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
        return `${label}\n${await response.text()}`;
      }),
    );
    return parts.join('\n\n');
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault?.();
    handle.close();
  };

  const handle = createPanelState(
    () => {
      panel.hidden = false;
      doc.addEventListener('keydown', onKey);
      if (!loaded) {
        loaded = true;
        load()
          .then((content) => {
            text.textContent = content;
          })
          .catch((cause: unknown) => {
            loaded = false;
            text.textContent = `Could not load the credits: ${String(cause)}`;
          });
      }
      close.focus?.();
    },
    () => {
      panel.hidden = true;
      doc.removeEventListener('keydown', onKey);
    },
  );

  button.addEventListener('click', () => {
    handle.toggle();
    button.blur();
  });
  close.addEventListener('click', () => handle.close());
  root.append(button);
  doc.body.append(panel);
  return handle;
}