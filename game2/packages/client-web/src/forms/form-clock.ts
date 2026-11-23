import { SOLDIER_FORM } from '@game2/contracts';
import type { FormId } from '@game2/contracts';
import type { FormTimerState } from '../hud/form-timer.js';

export interface FormLimits {
  /** Longest time in an animal form. */
  readonly maxFormMs: number;
  /** Wait after an animal form ended (early or at the limit) before the next transformation. */
  readonly formCooldownMs: number;
}


/** How long an animal form lasts and when the next one may start, kept on this page for play without a server. */
export interface FormClock {
  /** Tells the clock the form the player has at `nowMs`. Call it every step. */
  observe(form: FormId, nowMs: number): void;
  /** True while in an animal form whose time has run out. */
  expired(nowMs: number): boolean;
  /** Milliseconds until an animal form may start again; 0 when it may now. */
  waitMs(nowMs: number): number;
  /** For the animal bar. `animal` is the form T would take, undefined when there is none. */
  state(nowMs: number, animal: FormId | undefined): FormTimerState;
}

/** The same timing as the match rules: the form ends at the limit, and the cooldown starts when it ends. */
export function createFormClock(limits: FormLimits): FormClock {
  let form: FormId = SOLDIER_FORM;
  let endsAt = 0;
  let readyAt = 0;

  return {
    observe(next, nowMs) {
      if (next === form) return;
      if (next !== SOLDIER_FORM && form === SOLDIER_FORM) {
        endsAt = nowMs + limits.maxFormMs;
      } else if (next === SOLDIER_FORM) {
        // Changing back takes a moment, so a return after the limit still counts from the limit.
        readyAt = Math.min(nowMs, endsAt) + limits.formCooldownMs;
      }
      form = next;
    },
    expired(nowMs) {
      return form !== SOLDIER_FORM && nowMs >= endsAt;
    },
    waitMs(nowMs) {
      return form === SOLDIER_FORM ? Math.max(0, readyAt - nowMs) : 0;
    },
    state(nowMs, animal) {
      if (form !== SOLDIER_FORM) return { kind: 'active', form, secondsLeft: Math.max(0, endsAt - nowMs) / 1000, totalSeconds: limits.maxFormMs / 1000 };
      if (nowMs < readyAt) return { kind: 'cooldown', secondsLeft: (readyAt - nowMs) / 1000, totalSeconds: limits.formCooldownMs / 1000 };
      return animal === undefined ? { kind: 'hidden' } : { kind: 'ready', form: animal };
    },
  };
}