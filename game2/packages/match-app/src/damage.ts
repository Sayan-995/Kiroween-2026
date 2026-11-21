/** The rule numbers that decide how much health one hit takes. */
export interface DamageRules {
  /** Health taken by a body hit at close range. */
  readonly bodyDamage: number;
  /** A head hit does `bodyDamage * headMultiplier` before the fall-off. */
  readonly headMultiplier: number;
  /** Up to this distance a hit does its full damage. */
  readonly falloffStartCm: number;
  /** From this distance on a hit does `falloffMinPercent` of its damage. In between the share drops in a straight line. */
  readonly falloffEndCm: number;
  readonly falloffMinPercent: number;
  /** No single hit takes more health than this. */
  readonly maxHitDamage: number;
}

export type HitPartName = 'head' | 'body';

/** The share (whole percent) of a hit's damage that is left at `distanceCm`. */
export function falloffPercent(rules: DamageRules, distanceCm: number): number {
  const d = Math.max(0, Math.floor(distanceCm));
  if (d <= rules.falloffStartCm) return 100;
  if (d >= rules.falloffEndCm) return rules.falloffMinPercent;
  const lost = 100 - rules.falloffMinPercent;
  return 100 - Math.floor((lost * (d - rules.falloffStartCm)) / (rules.falloffEndCm - rules.falloffStartCm));
}

/**
 * Health taken by one hit on `part` from `distanceCm` away: the part's damage, less with distance, never more than
 * `maxHitDamage` and never less than 1. Integer arithmetic only, so every player and the server get the same number.
 */
export function hitDamage(rules: DamageRules, part: HitPartName, distanceCm: number): number {
  const base = part === 'head' ? rules.bodyDamage * rules.headMultiplier : rules.bodyDamage;
  const scaled = Math.floor((base * falloffPercent(rules, distanceCm) + 50) / 100);
  return Math.max(1, Math.min(rules.maxHitDamage, scaled));
}
