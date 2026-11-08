/**
 * Register datatype: a pure function over JSON, with no engine dependency.
 *
 * A register holds one value. Setting it replaces the value; when concurrent sets
 * are applied in log order, the later entry wins everywhere, so the result is
 * deterministic. Values must be JSON with safe integers only (no floats,
 * undefined, NaN or non-plain objects); large numbers belong in decimal strings.
 */

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

export class RegisterError extends Error {
  readonly code = "INVALID_REGISTER_VALUE";
  readonly path: string;

  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "RegisterError";
    this.path = path;
  }
}

function check(value: unknown, path: string): void {
  if (value === null || typeof value === "boolean" || typeof value === "string") return;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) {
      throw new RegisterError(path, "numbers must be safe integers (use a decimal string otherwise)");
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, i) => check(item, `${path}[${String(i)}]`));
    return;
  }
  if (typeof value === "object") {
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new RegisterError(path, "only plain objects are allowed");
    }
    for (const [key, item] of Object.entries(value)) check(item, `${path}.${key}`);
    return;
  }
  throw new RegisterError(path, `unsupported type ${typeof value}`);
}

/** Returns `next` as the register's new value; `current` is ignored (last write wins). */
export function set<T extends JsonValue>(_current: JsonValue | undefined, next: T): T {
  check(next, "$");
  return next;
}

export const register = { set } as const;
