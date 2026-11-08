import type { Context, InitContext } from "./context.js";
import type { ActionSpec } from "./schema.js";

/** Verdict returned by `validate`: allowed, or refused with a reason. */
export type Result =
  | { readonly ok: true }
  | { readonly ok: false; readonly message: string };

/**
 * Application rules. `validate` and `apply` must be pure and deterministic:
 * no clocks, unseeded randomness, I/O, or mutation of their inputs.
 */
export interface AppDefinition<S, A> {
  readonly id: string;
  readonly version: number;
  readonly actions: Readonly<Record<string, ActionSpec>>;
  initialState(ctx: InitContext): S;
  validate(state: S, action: A, ctx: Context): Result;
  apply(state: S, action: A, ctx: Context): S;
  describe?(action: A): string;
}
