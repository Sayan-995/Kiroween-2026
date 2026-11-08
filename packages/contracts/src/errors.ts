/**
 * Error codes. A const object plus a derived union type, so the codes are
 * both a runtime-readable list and a compile-time type.
 */
export const ErrorCodes = {
  INVALID_SHAPE: "INVALID_SHAPE",
  RATE_LIMITED: "RATE_LIMITED",
  FORBIDDEN: "FORBIDDEN",
  BAD_SIGNATURE: "BAD_SIGNATURE",
  DUPLICATE: "DUPLICATE",
  CONFLICT: "CONFLICT",
  INVALID: "INVALID",
  UNKNOWN_FORMAT: "UNKNOWN_FORMAT",
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

/** Typed rejection. Rejected actions are returned to the caller, never logged. */
export interface Rejection {
  readonly ok: false;
  readonly code: ErrorCode;
  readonly message: string;
  /** Optional machine-readable detail, JSON-safe values only. */
  readonly details?: Readonly<Record<string, string | number | boolean | null>>;
}

/** Conflict rejection carries the sequence of the winning entry. */
export interface ConflictRejection extends Rejection {
  readonly code: typeof ErrorCodes.CONFLICT;
  readonly winningSeq: number;
}
