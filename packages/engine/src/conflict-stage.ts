import { ErrorCodes } from "@syncengine/contracts";
import type {
  AppDefinition,
  ChangeLookup,
  ConflictDetails,
  ConflictFailure,
  ConflictResolverPort,
  Rejection,
  Seq,
  SignedAction,
} from "@syncengine/contracts";

/** Collaborators of the conflict stage. */
export interface ConflictStageOptions {
  readonly resolver: ConflictResolverPort;
  readonly changes: ChangeLookup;
}

/** Outcome of the stage: go on (with details for a custom policy) or reject. */
export type ConflictStageResult =
  | { readonly ok: true; readonly conflict?: ConflictDetails }
  | Rejection;

function isConflictFailure(e: unknown): e is ConflictFailure {
  if (!(e instanceof Error)) return false;
  const rejection = (e as { rejection?: { code?: unknown } }).rejection;
  return rejection?.code === ErrorCodes.CONFLICT;
}

/**
 * Judges an action against the entries logged since the state it was built on, using the
 * policy and touched paths its spec declares. A rejection by the policy comes back as a
 * CONFLICT rejection carrying the winning sequence number; it is never logged. Any other
 * resolver error propagates.
 *
 * `headSeq` is the sequence number of the latest logged entry. The result is the same
 * for the same log, so replay and live processing agree.
 */
export function checkConflict<S, A>(
  options: ConflictStageOptions,
  app: AppDefinition<S, A>,
  signed: SignedAction,
  headSeq: Seq,
): ConflictStageResult {
  const { action } = signed;
  const spec = Object.hasOwn(app.actions, action.type) ? app.actions[action.type] : undefined;
  const paths = spec?.paths?.(action.payload) ?? [];
  try {
    const verdict = options.resolver.resolve(spec?.policy, {
      paths,
      baseSeq: action.baseSeq,
      headSeq,
      changes: options.changes,
    });
    return verdict.kind === "proceedWithConflict"
      ? { ok: true, conflict: verdict.conflict }
      : { ok: true };
  } catch (e) {
    if (isConflictFailure(e)) return e.rejection;
    throw e;
  }
}
