/**
 * The messages the rules refuse an action with. Clients compare a refusal with these constants to decide what to do
 * (for example make a new room code on `codeInUse`), so nothing has to parse free text.
 */
export const REFUSALS = Object.freeze({
  badId: 'Invalid player id.',
  rules: 'The rules differ from the server. Restart the server and reload the page.',
  codeInUse: 'This room code is in use.',
  noRoom: 'No room with this code.',
  started: 'Game has started already.',
  /** A new player tried to join after the end, before the host opened the room for a new game. */
  inactive: 'The game is over. The room opens again when the host starts a new game.',
  notOver: 'The game is not over yet.',
  hostOnlyReopen: 'Only the host can start a new game.',
  full: 'The room is full.',
  notStarted: 'The match has not started yet.',
  ended: 'The match is over.',
  transformedAttack: 'A transformed player cannot attack.',
  deadTransform: 'A dead player cannot transform.',
  noKit: 'No health kit here.',
  kitNotReady: 'The health kit is not back yet.',
  healthFull: 'Health is full.',
  noAmmoPack: 'No ammo pack here.',
  ammoPackNotReady: 'The ammo pack is not back yet.',
  unknownForm: 'Unknown form.',
  sameForm: 'Already in this form.',
  hostOnly: 'Only the host can start the match.',
  notVenomous: 'Only the snake can bite.',
  biteNotReady: 'The bite is not ready yet.',
  venomNotDone: 'The venom has not killed this player.',
});

/** The refusal of a transformation during the cooldown. */
export function formNotReady(msLeft: number): string {
  return `Transform ready in ${Math.floor((msLeft + 999) / 1000)} s.`;
}
