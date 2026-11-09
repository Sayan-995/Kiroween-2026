/**
 * Log header creation and format version stamping (R3.1). The header is the
 * first chain record; its hash is the `prevHash` of the first entry.
 */
import { hashCanonicalHex } from "@syncengine/canonical";
import type { CanonicalValue } from "@syncengine/canonical";
import { LOG_FORMAT_VERSION } from "@syncengine/contracts";
import type { ApplicationId, ApplicationVersion, HashAlgorithm, LogHeader } from "@syncengine/contracts";

export type HeaderErrorCode =
  | "INVALID_APP_ID"
  | "INVALID_APP_VERSION"
  | "INVALID_FIELD"
  | "UNSUPPORTED_FORMAT_VERSION";

/** Defined header failure. `code` is stable. */
export class HeaderError extends Error {
  readonly code: HeaderErrorCode;
  constructor(code: HeaderErrorCode, message: string) {
    super(`log header: ${message}`);
    this.name = "HeaderError";
    this.code = code;
  }
}

export interface CreateHeaderInput {
  readonly appId: ApplicationId;
  readonly appVersion: ApplicationVersion;
  /** The algorithm that will hash this log; its name is recorded. */
  readonly hashAlgorithm: HashAlgorithm;
  /** Signature algorithm name; omit when signing is not used. */
  readonly signatureAlgorithm?: string;
  /** Seed commitment slot; omit until the seed-commit module fills it. */
  readonly seedCommitment?: string;
}

function optionalText(name: string, value: string | undefined): void {
  if (value !== undefined && (typeof value !== "string" || value === "")) {
    throw new HeaderError("INVALID_FIELD", `${name} must be a non-empty string when present`);
  }
}

/**
 * Builds a header stamped with the current `LOG_FORMAT_VERSION`. Absent
 * optional fields are omitted, never set to undefined, so hashing is stable.
 */
export function createHeader(input: CreateHeaderInput): LogHeader {
  if (typeof input.appId !== "string" || input.appId === "") {
    throw new HeaderError("INVALID_APP_ID", "appId must be a non-empty string");
  }
  if (!Number.isSafeInteger(input.appVersion) || input.appVersion < 0) {
    throw new HeaderError("INVALID_APP_VERSION", "appVersion must be a non-negative safe integer");
  }
  optionalText("signatureAlgorithm", input.signatureAlgorithm);
  optionalText("seedCommitment", input.seedCommitment);
  return {
    appId: input.appId,
    appVersion: input.appVersion,
    formatVersion: LOG_FORMAT_VERSION,
    hashAlgorithm: input.hashAlgorithm.name,
    ...(input.signatureAlgorithm !== undefined && { signatureAlgorithm: input.signatureAlgorithm }),
    ...(input.seedCommitment !== undefined && { seedCommitment: input.seedCommitment }),
  };
}

/** Throws `UNSUPPORTED_FORMAT_VERSION` unless the header matches this build's format. */
export function assertSupportedFormat(header: LogHeader): void {
  if (header.formatVersion !== LOG_FORMAT_VERSION) {
    throw new HeaderError(
      "UNSUPPORTED_FORMAT_VERSION",
      `format version "${header.formatVersion}" is not supported (expected "${LOG_FORMAT_VERSION}")`,
    );
  }
}

/** Lowercase hex hash of the canonical header; the chain's starting `prevHash`. */
export function hashHeader(alg: HashAlgorithm, header: LogHeader): string {
  return hashCanonicalHex(alg, header as unknown as CanonicalValue);
}
