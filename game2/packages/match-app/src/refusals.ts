/**
 * The messages the rules refuse an action with. Clients compare a refusal with these constants to decide what to do
 * (for example make a new room code on `codeInUse`), so nothing has to parse free text.
 */
export const REFUSALS = Object.freeze({
  badId: 'Invalid player id.',
  rules: 'The rules differ from the server. Restart the server and reload the page.',
  codeInUse: 'This room code is in use.',
  noRoom: 'No room with this code.',
  started: 'The match has already started.',
  full: 'The room is full.',
  notStarted: 'The match has not started yet.',
});
