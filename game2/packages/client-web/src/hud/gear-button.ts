import { installHudStyles } from './hud-theme.js';

export interface GearButton {
  dispose(): void;
}

/** Bottom right: a round gold-ringed gear with two pines beside it. A click opens Settings. */
export function createGearButton(doc: Document, root: HTMLElement, onClick: () => void): GearButton {
  installHudStyles(doc);
  const pines = doc.createElement('div');
  pines.id = 'hud-gear-pines';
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
  root.append(pines, button);
  return {
    dispose() {
      button.removeEventListener('click', click);
      button.remove();
      pines.remove();
    },
  };
}