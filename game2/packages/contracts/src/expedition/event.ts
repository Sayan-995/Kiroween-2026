import type { Command } from './command.js';
import type { ModuleId } from './ids.js';
import type { MatchConfig } from './match-config.js';
import type { RuleInt } from './numbers.js';
import type { PoseSample } from './pose.js';

export const LOG_FORMAT_VERSION = 1 as const;

export interface DomainEvent<P = unknown> {
  readonly type: `${string}/${string}`;
  readonly payload: P;
  readonly cause?: { readonly kind: 'command' | 'system' | 'observer'; readonly by: string };
}

export interface TickRecord {
  readonly tick: RuleInt;
  readonly poses: readonly PoseSample[];
  readonly commands: readonly Command[];
  readonly events: readonly DomainEvent[];
}

export interface LogHeader {
  readonly logFormatVersion: typeof LOG_FORMAT_VERSION;
  readonly matchConfig: MatchConfig;
  readonly zoneConfig: { readonly formatVersion: 1; readonly sha256: string };
  readonly modules: readonly { readonly id: ModuleId; readonly version: RuleInt }[];
}
