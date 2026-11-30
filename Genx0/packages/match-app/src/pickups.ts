/**
 * How a player's own pickups (health kits, ammo packs) follow what it needs. Pure numbers, shared by the rules and the
 * client, so both count the same.
 */

/**
 * How many pickups of one kind a player should have out: none while it holds `full` or more, then one more for every
 * `1 / max` of `full` that is missing, up to `max`. With `max` 3 and 100 health: 99 to 67 health gives 1 kit, 66 to 34
 * gives 2, 33 or less gives 3.
 */
export function wantedPickups(have: number, full: number, max: number): number {
  if (max <= 0 || full <= 0 || have >= full) return 0;
  const missing = (full - Math.max(0, have)) / full;
  return Math.min(max, Math.max(1, Math.ceil(missing * max - 1e-9)));
}

/**
 * Distance from the player at which a new pickup is put: `near` when nothing is left, `far` when almost nothing is
 * missing, growing in a straight line with what is left. So a badly hurt player finds a kit close by.
 */
export function pickupDistance(have: number, full: number, near: number, far: number): number {
  const left = full <= 0 ? 0 : Math.min(1, Math.max(0, have / full));
  return near + (far - near) * left;
}

/** The kits a player should have out: as `wantedPickups` for its health, and at least one while venom works on it (a kit cures it). */
export function wantedKits(health: number, maxHealth: number, poisoned: boolean, max: number): number {
  const wanted = wantedPickups(health, maxHealth, max);
  return poisoned && max > 0 ? Math.max(1, wanted) : wanted;
}
