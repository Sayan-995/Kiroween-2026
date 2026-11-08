import { ErrorCodes } from "@syncengine/contracts";
import type { AppDefinition, Context, Rejection } from "@syncengine/contracts";

/** Successful step: the state produced by the rules. */
export interface Applied<S> {
  readonly ok: true;
  readonly state: S;
}

export type ValidateApplyResult<S> = Applied<S> | Rejection;

// Available in Node 17+ and browsers; the project's type libs do not declare it.
declare function structuredClone<T>(value: T): T;

/** Clones a value and freezes every object in it, so writes through it throw. */
function frozenCopy<T>(value: T): T {
  const copy = structuredClone(value);
  const seen = new Set<object>();
  const visit = (v: unknown): void => {
    if (typeof v !== "object" || v === null || seen.has(v)) return;
    seen.add(v);
    Object.freeze(v);
    for (const key of Reflect.ownKeys(v)) visit((v as Record<PropertyKey, unknown>)[key]);
  };
  visit(copy);
  return copy;
}

const invalid = (message: string): Rejection => ({ ok: false, code: ErrorCodes.INVALID, message });

const describeError = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * Runs the application's `validate` and then `apply` against `state`.
 *
 * Rules receive frozen copies of the state and action, so the caller's state is never
 * touched and any attempt by a rule to mutate its inputs fails. A failed validation, a
 * rule that throws, or an `apply` that returns nothing yields an INVALID rejection;
 * nothing escapes to crash the room, and no state is produced for a rejection.
 */
export function validateAndApply<S, A>(
  app: AppDefinition<S, A>,
  state: S,
  action: A,
  ctx: Context,
): ValidateApplyResult<S> {
  let frozenAction: A;
  try {
    frozenAction = frozenCopy(action);
    const verdict = app.validate(frozenCopy(state), frozenAction, ctx);
    if (!verdict.ok) return invalid(verdict.message);
  } catch (e) {
    return invalid(`validate failed: ${describeError(e)}`);
  }

  try {
    const next = app.apply(frozenCopy(state), frozenAction, ctx);
    if (next === undefined) return invalid("apply returned no state");
    return { ok: true, state: next };
  } catch (e) {
    return invalid(`apply failed: ${describeError(e)}`);
  }
}
