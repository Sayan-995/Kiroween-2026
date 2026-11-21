import { installEntranceStyles } from '../start/entrance-theme.js';
import type { PanelHandle } from './panel-handle.js';

export interface LicenseSource {
  readonly label: string;
  readonly url: string;
}

/**
 * A Credits button and a panel that shows each license text exactly as it is in its `license.txt`.
 * The panel is added to the page body so it stays above the entrance screens. The handle opens, closes or flips it.
 */
export function createCreditsPanel(doc: Document, root: HTMLElement, sources: readonly LicenseSource[]): PanelHandle {
  installEntranceStyles(doc);
  const button = doc.createElement('button');
  button.className = 'corner-button';
  button.textContent = 'Credits';
  button.style.cssText = 'position:absolute;bottom:8px;right:8px;font:12px system-ui,sans-serif;padding:4px 10px;';

  const panel = doc.createElement('div');
  panel.id = 'credits-panel';
  panel.className = 'ent-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Credits');

  const header = doc.createElement('div');
  header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px;';
  const heading = doc.createElement('h2');
  heading.textContent = 'Credits';
  heading.className = 'ent-label';
  heading.style.cssText = 'margin:0;font-size:1.1em;';
  const close = doc.createElement('button');
  close.className = 'ent-button';
  close.textContent = 'Close';
  header.append(heading, close);

  const text = doc.createElement('pre');
  text.style.cssText = 'margin:0;white-space:pre-wrap;font:12px/1.4 monospace;';
  text.textContent = 'Loading credits...';
  panel.append(header, text);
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
    if (event.key === 'Escape') handle.close();
  };

  const handle: PanelHandle = {
    open(): void {
      if (!panel.hidden) return;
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
    },
    close(): void {
      if (panel.hidden) return;
      panel.hidden = true;
      doc.removeEventListener('keydown', onKey);
    },
    toggle(): void {
      if (panel.hidden) handle.open();
      else handle.close();
    },
  };

  button.addEventListener('click', () => {
    handle.toggle();
    button.blur();
  });
  close.addEventListener('click', () => handle.close());
  root.append(button);
  doc.body.append(panel);
  return handle;
}
