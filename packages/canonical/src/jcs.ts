/**
 * RFC 8785 (JCS) canonicalizer. Pure and stateless: no module-level mutable state.
 *
 * Numbers: only safe integers are accepted; anything unsupported throws CanonicalizeError.
 */

import { utf8ToBytes } from "@noble/hashes/utils";

export type CanonicalValue =
  | null
  | boolean
  | number
  | string
  | readonly CanonicalValue[]
  | { readonly [key: string]: CanonicalValue };

export type CanonicalizeErrorCode =
  | "NOT_SAFE_INTEGER"
  | "NON_FINITE_NUMBER"
  | "UNSUPPORTED_TYPE"
  | "UNSUPPORTED_VALUE"
  | "CIRCULAR_REFERENCE";

function formatPath(path: Path): string {
  return path.reduce<string>((acc, seg) => (typeof seg === "number" ? `${acc}[${seg}]` : `${acc}.${seg}`), "$");
}

/** Defined serialization failure (R2). `code` is stable; `path` locates the offending value. */
export class CanonicalizeError extends TypeError {
  readonly code: CanonicalizeErrorCode;
  readonly path: readonly (string | number)[];
  constructor(code: CanonicalizeErrorCode, path: readonly (string | number)[], detail: string) {
    super(`canonicalize: ${detail} at ${formatPath(path)}`);
    this.name = "CanonicalizeError";
    this.code = code;
    this.path = path;
  }
}
function compareUtf16(a: string, b: string): number {
  // JS string comparison is by UTF-16 code unit, exactly what RFC 8785 requires.
  return a < b ? -1 : a > b ? 1 : 0;
}

/** JSON string escaping per RFC 8785 section 3.2.2.2 (lowercase \u hex, no extra escapes). */
function serializeString(s: string): string {
  // JSON.stringify yields the JCS form: short escapes for \b \t \n \f \r \" \\,
  // lowercase \u00xx for other controls, and \udxxx for lone surrogates.
  return JSON.stringify(s);
}

type Path = readonly (string | number)[];

function fail(code: CanonicalizeErrorCode, path: Path, detail: string): never {
  throw new CanonicalizeError(code, path, detail);
}

function serialize(value: unknown, path: Path, ancestors: readonly object[]): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "string":
      return serializeString(value);
    case "number":
      if (Number.isNaN(value) || value === Infinity || value === -Infinity) {
        return fail("NON_FINITE_NUMBER", path, `non-finite number ${String(value)}`);
      }
      if (!Number.isSafeInteger(value)) {
        return fail("NOT_SAFE_INTEGER", path, `number ${String(value)} is not a safe integer (use a decimal string)`);
      }
      return Object.is(value, -0) ? "0" : String(value);
    case "object": {
      if (ancestors.includes(value)) return fail("CIRCULAR_REFERENCE", path, "circular reference");
      const nextAncestors = [...ancestors, value];
      if (Array.isArray(value)) {
        const parts: string[] = [];
        for (let i = 0; i < value.length; i++) {
          if (!(i in value)) return fail("UNSUPPORTED_VALUE", [...path, i], "sparse array hole");
          parts.push(serialize(value[i], [...path, i], nextAncestors));
        }
        return `[${parts.join(",")}]`;
      }
      const proto: unknown = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        return fail("UNSUPPORTED_VALUE", path, "only plain objects and arrays are supported");
      }
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj).sort(compareUtf16);
      const parts = keys.map((k) => `${serializeString(k)}:${serialize(obj[k], [...path, k], nextAncestors)}`);
      return `{${parts.join(",")}}`;
    }
    default:
      // undefined, bigint, symbol, function
      return fail("UNSUPPORTED_TYPE", path, `unsupported type ${typeof value}`);
  }
}
/** Returns the JCS canonical form of `value` as text (the string `canonicalize` encodes). */
export function canonicalizeToString(value: CanonicalValue): string {
  return serialize(value, [], []);
}

/** Returns the JCS canonical form of `value` encoded as UTF-8. */
export function canonicalize(value: CanonicalValue): Uint8Array {
  return utf8ToBytes(serialize(value, [], []));
}
