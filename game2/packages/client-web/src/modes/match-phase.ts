import type { MatchView } from '@game2/contracts';

export type MatchPhase = 'lobby' | 'match' | 'ended';

/**
 * The phase of the room as this page sees it. The rules decide with the time of each log entry; the page only needs it
 * to know when to leave the lobby screen and when to show the final scores, so it uses its estimate of the server clock.
 */
export function phaseOf(view: MatchView, serverNow: number | undefined): MatchPhase {
  if (view.room === undefined || serverNow === undefined) return 'lobby';
  if (serverNow < view.room.startsAt) return 'lobby';
  return serverNow < view.room.endsAt ? 'match' : 'ended';
}

/** Seconds of match time left, never below 0. Undefined while the room or the server clock is not known. */
export function matchSecondsLeft(view: MatchView, serverNow: number | undefined): number | undefined {
  if (view.room === undefined || serverNow === undefined) return undefined;
  return Math.max(0, (view.room.endsAt - serverNow) / 1000);
}

/** "9:05" for 545 seconds; rounds up, so 0:00 shows only when the time is over. */
export function formatClock(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Whole seconds until the match starts, never below 0. Undefined while the server clock is not known yet. */
export function secondsLeft(view: MatchView, serverNow: number | undefined): number | undefined {
  if (view.room === undefined || serverNow === undefined) return undefined;
  return Math.max(0, Math.ceil((view.room.startsAt - serverNow) / 1000));
}
