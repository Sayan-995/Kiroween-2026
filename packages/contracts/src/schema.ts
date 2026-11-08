/**
 * Payload schema port. Types only, no behavior.
 *
 * Applications bring their own validator (any library whose objects fit this shape)
 * so the engine never depends on a concrete schema library.
 */

/** Outcome of checking a value against a schema. */
export type SchemaResult =
  | { readonly success: true }
  | { readonly success: false; readonly message: string };

/** Checks an unknown value. Must be pure and must not mutate its input. */
export interface Schema {
  safeParse(value: unknown): SchemaResult;
}

/** Per-action-type declaration supplied by the application definition. */
export interface ActionSpec {
  readonly policy?: "strict" | "rebase" | "custom";
  /** Paths touched by the payload, used by conflict policies. */
  paths?(payload: unknown): string[];
  /** Shape of the action payload. */
  readonly schema: Schema;
}
