import type { HitPart } from '@game2/contracts';

export interface DamageConfig {
  /** Health taken by a hit on the body. */
  readonly body: number;
  /** A hit on the head does `body * headMultiplier`. */
  readonly headMultiplier: number;
}

export const DEFAULT_DAMAGE_CONFIG: DamageConfig = Object.freeze({
  body: 20,
  headMultiplier: 2,
});

export function damageFor(part: HitPart, config: DamageConfig = DEFAULT_DAMAGE_CONFIG): number {
  return part === 'head' ? config.body * config.headMultiplier : config.body;
}
