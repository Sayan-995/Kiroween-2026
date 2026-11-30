/** A countdown in whole fixed steps. It keeps running whatever form the player is in. */
export interface Cooldown {
  readonly ticksLeft: number;
  readonly ticksTotal: number;
  /** Starts the countdown from the full length. */
  start(): void;
  /** Counts one fixed step. */
  tick(): void;
}

export function createCooldown(ticksTotal: number): Cooldown {
  let left = 0;
  return {
    get ticksLeft(): number {
      return left;
    },
    ticksTotal,
    start(): void {
      left = ticksTotal;
    },
    tick(): void {
      if (left > 0) left -= 1;
    },
  };
}
