import { installHudStyles } from './hud-theme.js';

export interface GearButton {
  dispose(): void;
}

/** Bottom right: a small gear in a notched gold ring. A click opens Settings. */
export function createGearButton(doc: Document, root: HTMLElement, onClick: () => void): GearButton {
  installHudStyles(doc);
  const button = doc.createElement('button');
  button.id = 'hud-gear';
  button.type = 'button';
  button.title = 'Settings (Esc)';
  button.setAttribute('aria-label', 'Settings');
  const click = (): void => {
    // Keep the keyboard for the game, not for the button.
    button.blur();
    onClick();
  };
  button.addEventListener('click', click);
  root.append(button);
  return {
    dispose() {
      button.removeEventListener('click', click);
      button.remove();
    },
  };
}