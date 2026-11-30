import type { PlayerPanel } from '../hud/player-panel.js';
import type { RifleAsset } from '../view/character/rifle-asset.js';
import { renderWeaponIcon } from './weapon-icon.js';
import type { WeaponDef } from './weapon-registry.js';

/**
 * Puts the held weapon in the player panel's badge: a picture file at once, or a picture drawn from the model once
 * the model is in (it comes with the background download). Until then, and when it fails, the name is shown.
 */
export function showHeldWeapon(doc: Document, panel: PlayerPanel, weapon: WeaponDef, rifle: Promise<RifleAsset | undefined>, alive: () => boolean): void {
  if (weapon.icon.kind === 'file') {
    panel.setWeapon(weapon.name, weapon.icon.url);
    return;
  }
  panel.setWeapon(weapon.name, undefined);
  const iconSpec = weapon.icon;
  if (weapon.model !== 'm16') return;
  void rifle.then((asset) => {
    if (asset === undefined || !alive()) return;
    const url = renderWeaponIcon(doc, asset.instantiate().root, iconSpec);
    if (url !== undefined) panel.setWeapon(weapon.name, url);
  });
}