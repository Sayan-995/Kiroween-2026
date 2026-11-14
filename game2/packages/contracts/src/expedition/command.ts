import type { PartyMemberId } from './ids.js';

export interface Command<P = unknown> {
  readonly type: `${string}/${string}`;
  readonly actor: PartyMemberId | 'system';
  readonly payload: P;
}

export interface Rejection {
  readonly code: string;
  readonly message: string;
  readonly command: Command;
}
