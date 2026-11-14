import type { ModuleId, PartyMemberId } from './ids.js';
import type { RuleInt } from './numbers.js';

export interface PartyMember {
  readonly id: PartyMemberId;
  readonly kind: 'human' | 'ai';
  readonly role: string;
}

export interface EnabledModule {
  readonly id: ModuleId;
  readonly version: RuleInt;
}

export interface MatchConfig {
  readonly seed: RuleInt;
  readonly partySize: RuleInt;
  readonly party: readonly PartyMember[];
  readonly modules: readonly EnabledModule[];
  readonly zoneConfigVersion: RuleInt;
  readonly tuning?: Readonly<Record<string, unknown>>;
}
