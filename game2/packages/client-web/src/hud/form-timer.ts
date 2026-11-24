export type FormTimerState =
  /** No animal form can be taken now (no animal in the match, before the start, or dead). */
  | { readonly kind: 'hidden' }
  /** In an animal form: seconds left of `totalSeconds`. */
  | { readonly kind: 'active'; readonly form: string; readonly secondsLeft: number; readonly totalSeconds: number }
  /** Back as the soldier, waiting `secondsLeft` of `totalSeconds` for the next transformation. */
  | { readonly kind: 'cooldown'; readonly secondsLeft: number; readonly totalSeconds: number; readonly startFill?: number }
  /** T would work now. */
  | { readonly kind: 'ready'; readonly form: string };

/** How the blue animal bar looks: `fill` from 0 to 1. */
export interface FormMeter {
  readonly fill: number;
  /** `draining` while in an animal form, `refilling` during the cooldown, `ready` when full and usable, `off` when not usable. */
  readonly look: 'draining' | 'refilling' | 'ready' | 'off';
}

const unit = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0);

/** The bar empties while the animal form lasts, refills during the cooldown, and is full once T works again. */
export function formMeter(state: FormTimerState): FormMeter {
  switch (state.kind) {
    case 'active':
      return { fill: state.totalSeconds > 0 ? unit(state.secondsLeft / state.totalSeconds) : 0, look: 'draining' };
    case 'cooldown': {
      // The bar fills from where the form left it (startFill, 0 when it ran out) up to full when the cooldown ends.
      const start = unit(state.startFill ?? 0);
      return { fill: state.totalSeconds > 0 ? unit(start + (1 - start) * unit(1 - state.secondsLeft / state.totalSeconds)) : 1, look: 'refilling' };
    }
    case 'ready':
      return { fill: 1, look: 'ready' };
    case 'hidden':
      return { fill: 1, look: 'off' };
  }
}