import type { MatchView } from '@game2/contracts';

export type MatchPhase = 'lobby' | 'match';

/**
 * The phase of the room as this page sees it. The rules decide with the time of each log entry; the page only needs it
 * to know when to leave the lobby screen, so it uses its estimate of the server clock.
 */
export function phaseOf(view: MatchView, serverNow: number | undefined): MatchPhase {
  if (view.room === undefined || serverNow === undefined) return 'lobby';
  return serverNow < view.room.startsAt ? 'lobby' : 'match';
}

/** Whole seconds until the match starts, never below 0. Undefined while the server clock is not known yet. */
export function secondsLeft(view: MatchView, serverNow: number | undefined): number | undefined {
  if (view.room === undefined || serverNow === undefined) return undefined;
  return Math.max(0, Math.ceil((view.room.startsAt - serverNow) / 1000));
}
