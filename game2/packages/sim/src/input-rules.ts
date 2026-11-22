import type { InputFrame } from '@game2/contracts';

/** Sprinting needs Shift and forward movement, and aiming cancels it. */
export function isSprinting(input: Pick<InputFrame, 'sprint' | 'moveZ' | 'aim'>): boolean {
  return input.sprint && input.moveZ === 1 && !input.aim;
}
