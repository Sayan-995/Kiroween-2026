import type { InputFrame } from '@game2/contracts';

/** Sprinting needs Shift and forward movement. */
export function isSprinting(input: Pick<InputFrame, 'sprint' | 'moveZ'>): boolean {
  return input.sprint && input.moveZ === 1;
}
