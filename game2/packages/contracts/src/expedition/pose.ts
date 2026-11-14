import type { PartyMemberId } from './ids.js';
import type { Cm3, Mrad, RuleInt } from './numbers.js';

export interface PoseSample {
  readonly member: PartyMemberId;
  readonly feet: Cm3;
  readonly yaw: Mrad;
  readonly grounded: boolean;
  readonly speedCmPerS: RuleInt;
  readonly sprint: boolean;
  readonly slowWalk: boolean;
}

export type RecordedPoseSample = PoseSample & { readonly stale: boolean };
