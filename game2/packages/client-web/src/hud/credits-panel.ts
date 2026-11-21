export interface LicenseSource {
  readonly label: string;
  readonly url: string;
}

/** A Credits button and a panel that shows each license text exactly as it is in its `license.txt`. */
export function createCreditsPanel(doc: Document, root: HTMLElement, sources: readonly LicenseSource[]): void {
  const button = doc.createElement('button');
  button.className = 'corner-button';
  button.textContent = 'Credits';
  button.style.cssText = 'position:absolute;bottom:8px;right:8px;font:12px system-ui,sans-serif;padding:4px 10px;';
  const panel = doc.createElement('pre');
  panel.id = 'credits-panel';
  panel.style.cssText =
    'position:absolute;bottom:40px;right:8px;max-width:min(560px,90vw);max-height:70vh;overflow:auto;margin:0;display:none;white-space:pre-wrap;font:12px/1.4 monospace;background:rgba(0,0,0,0.8);padding:10px 12px;border-radius:4px;';
  panel.textContent = 'Loading credits...';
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

  button.addEventListener('click', () => {
    const open = panel.style.display === 'none';
    panel.style.display = open ? 'block' : 'none';
    if (open && !loaded) {
      loaded = true;
      load()
        .then((text) => {
          panel.textContent = text;
        })
        .catch((cause: unknown) => {
          loaded = false;
          panel.textContent = `Could not load the credits: ${String(cause)}`;
        });
    }
  });
  root.append(button, panel);
}
