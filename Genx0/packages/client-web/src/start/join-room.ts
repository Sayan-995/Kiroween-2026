import type { MatchSession } from '@game2/contracts';
import { REFUSALS } from '@game2/match-app';
import type { JoinMode } from '@game2/match-app';

export type JoinRequest = { readonly kind: 'create' } | { readonly kind: 'join'; readonly code: string };

export type JoinResult = { readonly ok: true; readonly session: MatchSession } | { readonly ok: false; readonly message: string };

export interface JoinRoomDeps {
  /** Builds a session for a room. It is not started yet. */
  readonly connect: (code: string, intent: JoinMode) => MatchSession;
  readonly newCode: () => string;
  readonly schedule: (delayMs: number, callback: () => void) => () => void;
  /** The server address, for the "cannot reach" message. */
  readonly serverLabel: string;
  readonly timeoutMs?: number;
}

/** A new code is tried this many times when the code is already in use. */
const CREATE_ATTEMPTS = 5;
const DEFAULT_TIMEOUT_MS = 10_000;

type Outcome = { readonly kind: 'joined' } | { readonly kind: 'refused'; readonly message: string } | { readonly kind: 'timeout' };

/**
 * Waits until this page's join is in the shared state, the server refuses it, or the time runs out. "Joined" is read
 * from the server clock estimate, which only appears once this page's own join entry was applied.
 */
function waitForJoin(session: MatchSession, deps: JoinRoomDeps): Promise<Outcome> {
  return new Promise<Outcome>((resolve) => {
    const cleanups: Array<() => void> = [];
    const finish = (outcome: Outcome): void => {
      for (const cleanup of cleanups.splice(0)) cleanup();
      resolve(outcome);
    };
    const look = (): void => {
      if (session.status() === 'refused') finish({ kind: 'refused', message: session.refusal() ?? 'The server refused this player.' });
      else if (session.serverNow() !== undefined && session.view().self !== undefined) finish({ kind: 'joined' });
    };
    cleanups.push(
      session.onView(look),
      session.onStatus(look),
      deps.schedule(deps.timeoutMs ?? DEFAULT_TIMEOUT_MS, () => finish({ kind: 'timeout' })),
    );
    session.start();
    look();
  });
}

/**
 * Creates a room (with a fresh code, retried when the code is taken) or joins one by its code. On success the session
 * is started and joined; on failure it is closed and the message says why.
 */
export async function joinRoom(request: JoinRequest, deps: JoinRoomDeps): Promise<JoinResult> {
  const attempts = request.kind === 'create' ? CREATE_ATTEMPTS : 1;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const code = request.kind === 'create' ? deps.newCode() : request.code;
    const session = deps.connect(code, request.kind);
    const outcome = await waitForJoin(session, deps);
    if (outcome.kind === 'joined') return { ok: true, session };
    session.close();
    if (outcome.kind === 'timeout') return { ok: false, message: `Cannot reach the game server at ${deps.serverLabel}. Is it running?` };
    if (request.kind === 'create' && outcome.message === REFUSALS.codeInUse) continue;
    return { ok: false, message: outcome.message };
  }
  return { ok: false, message: 'Could not create a room. Try again.' };
}
