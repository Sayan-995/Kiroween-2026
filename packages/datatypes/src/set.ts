/**
 * Set datatype: a pure function over JSON, with no engine dependency.
 *
 * State is an array of unique string members sorted by UTF-16 code unit, so equal
 * sets always serialize identically. Add and remove are idempotent, and applying
 * them in log order is deterministic on every replica.
 */

export type SetValue = readonly string[];

export class SetError extends Error {
  readonly code = "INVALID_SET_MEMBER";

  constructor(message: string) {
    super(message);
    this.name = "SetError";
  }
}

function checkMember(member: unknown): asserts member is string {
  if (typeof member !== "string") throw new SetError("set members must be strings");
}

function canonical(members: Iterable<string>): string[] {
  const out = [...new Set(members)];
  for (const m of out) checkMember(m);
  // Default sort compares UTF-16 code units: locale independent.
  return out.sort();
}

/** Normalizes any collection of string members to sorted, de-duplicated form. */
export function normalizeSet(members: Iterable<string> = []): SetValue {
  return canonical(members);
}

/** Returns the set with `member` added. Inputs are not mutated. */
export function add(current: SetValue | undefined, member: string): SetValue {
  checkMember(member);
  return canonical([...(current ?? []), member]);
}

/** Returns the set without `member`. Removing an absent member is a no-op. */
export function remove(current: SetValue | undefined, member: string): SetValue {
  checkMember(member);
  return canonical((current ?? []).filter((m) => m !== member));
}

export const set = { add, remove, normalize: normalizeSet } as const;
