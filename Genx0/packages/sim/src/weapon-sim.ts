import { err, ok } from '@game2/contracts';
import type { InputFrame, Result } from '@game2/contracts';
import { z } from 'zod';
import { isSprinting } from './input-rules.js';

/** All times are in fixed steps, so the weapon is exact data and replays the same way every time. */
export interface WeaponConfig {
  readonly magazineSize: number;
  readonly reserveAmmo: number;
  /** When true, reloads refill the magazine without taking from the reserve, so ammo never runs out. */
  readonly infiniteReserve: boolean;
  /** Steps between two shots. 6 steps at 60 Hz is 600 rounds per minute. */
  readonly fireIntervalTicks: number;
  /** Steps a reload takes. 225 steps at 60 Hz is 3.75 seconds (the Reload clip played at 1.5 times its speed). */
  readonly reloadTicks: number;
}

/** A soldier starts with 50 rounds: a full magazine of 30 and 20 in reserve. Ammo packs add to the reserve. */
export const DEFAULT_WEAPON_CONFIG: WeaponConfig = Object.freeze({
  magazineSize: 30,
  reserveAmmo: 20,
  infiniteReserve: false,
  fireIntervalTicks: 6,
  reloadTicks: 225,
});

export type WeaponPhase = 'ready' | 'reloading';

export interface WeaponState {
  readonly tick: number;
  readonly phase: WeaponPhase;
  readonly magazine: number;
  readonly reserve: number;
  readonly cooldownTicks: number;
  readonly reloadTicksLeft: number;
  readonly shotsFired: number;
}

export type WeaponEvent = 'shot' | 'dry-fire' | 'reload-start' | 'reload-end';

export interface WeaponStep {
  readonly state: WeaponState;
  readonly events: readonly WeaponEvent[];
}

export type WeaponFrame = Pick<InputFrame, 'fire' | 'reload' | 'sprint' | 'moveZ' | 'aim'>;

export interface WeaponSim {
  readonly state: WeaponState;
  /** Advances one fixed step. */
  step(frame: WeaponFrame): WeaponStep;
  /** Full magazine and reserve, ready to fire, no cooldown. Used after a respawn. The step counter and shot count carry on. */
  reset(): void;
  /** Adds `rounds` to the reserve (an ammo pack). The next reload, or the next pull of an empty trigger, takes from it. */
  addReserve(rounds: number): void;
}

/** The reserve never holds more than this, however many packs are picked up. */
export const MAX_RESERVE = 5000;

export interface WeaponConfigError {
  readonly key: string;
  readonly message: string;
}

const schema = z.strictObject({
  magazineSize: z.number().int().min(1).max(500),
  reserveAmmo: z.number().int().min(0).max(5000),
  infiniteReserve: z.boolean(),
  fireIntervalTicks: z.number().int().min(1).max(600),
  reloadTicks: z.number().int().min(1).max(3600),
});

export function validateWeaponConfig(raw: unknown): Result<WeaponConfig, readonly WeaponConfigError[]> {
  const parsed = schema.safeParse(raw);
  if (parsed.success) return ok(Object.freeze({ ...parsed.data }));
  return err(
    parsed.error.issues.map((issue) => ({
      key: issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)',
      message: issue.message,
    })),
  );
}

/** Magazine, reserve, fire rate and reload. Firing is blocked while sprinting and while reloading. */
export function createWeaponSim(config: WeaponConfig): WeaponSim {
  const fresh = (tick: number, shotsFired: number): WeaponState =>
    Object.freeze({
      tick,
      phase: 'ready',
      magazine: config.magazineSize,
      reserve: config.reserveAmmo,
      cooldownTicks: 0,
      reloadTicksLeft: 0,
      shotsFired,
    });
  let state: WeaponState = fresh(0, 0);

  function step(frame: WeaponFrame): WeaponStep {
    const events: WeaponEvent[] = [];
    let { phase, magazine, reserve, cooldownTicks, reloadTicksLeft, shotsFired } = state;
    cooldownTicks = Math.max(0, cooldownTicks - 1);
    const hasReserve = config.infiniteReserve || reserve > 0;

    const startReload = (): void => {
      phase = 'reloading';
      reloadTicksLeft = config.reloadTicks;
      events.push('reload-start');
    };

    if (phase === 'reloading') {
      reloadTicksLeft -= 1;
      if (reloadTicksLeft <= 0) {
        const missing = config.magazineSize - magazine;
        const taken = config.infiniteReserve ? missing : Math.min(missing, reserve);
        magazine += taken;
        if (!config.infiniteReserve) reserve -= taken;
        phase = 'ready';
        reloadTicksLeft = 0;
        events.push('reload-end');
      }
    } else if (frame.reload && magazine < config.magazineSize && hasReserve) {
      startReload();
    } else if (frame.fire && !isSprinting(frame) && cooldownTicks === 0) {
      if (magazine > 0) {
        magazine -= 1;
        shotsFired += 1;
        cooldownTicks = config.fireIntervalTicks;
        events.push('shot');
      } else if (hasReserve) {
        startReload();
      } else {
        cooldownTicks = config.fireIntervalTicks;
        events.push('dry-fire');
      }
    }

    state = Object.freeze({ tick: state.tick + 1, phase, magazine, reserve, cooldownTicks, reloadTicksLeft, shotsFired });
    return { state, events };
  }

  return {
    get state() {
      return state;
    },
    step,
    reset() {
      state = fresh(state.tick, state.shotsFired);
    },
    addReserve(rounds) {
      if (!(rounds > 0)) return;
      state = Object.freeze({ ...state, reserve: Math.min(MAX_RESERVE, state.reserve + Math.floor(rounds)) });
    },
  };
}
