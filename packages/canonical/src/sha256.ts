/**
 * SHA-256 backed by the audited `@noble/hashes` library; this package does not
 * maintain its own hash implementation. Stateless and safe to share.
 */
import { sha256 as nobleSha256 } from "@noble/hashes/sha2";
import type { HashAlgorithm } from "@syncengine/contracts";

export const SHA256_NAME = "sha-256";

/** Computes the SHA-256 digest (32 bytes) of `bytes`. */
export function sha256(bytes: Uint8Array): Uint8Array {
  return nobleSha256(bytes);
}

/** Creates the default SHA-256 algorithm. */
export function createSha256(): HashAlgorithm {
  return { name: SHA256_NAME, digest: sha256 };
}