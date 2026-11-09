export const PACKAGE_NAME = "@syncengine/canonical";
export { canonicalize, canonicalizeToString, CanonicalizeError } from "./jcs.js";
export type { CanonicalValue, CanonicalizeErrorCode } from "./jcs.js";
export { SHA256_NAME, createSha256, sha256 } from "./sha256.js";
export {
  HashAlgorithmRegistry,
  HashRegistryError,
  createDefaultHashRegistry,
  hashCanonical,
  hashCanonicalHex,
  toHex,
} from "./registry.js";
export type { HashRegistryErrorCode } from "./registry.js";
export { createSeededRng, rngForEntry } from "./seeded-rng.js";
export { CANONICAL_VECTORS_VERSION, canonicalVectors, rejectionVectors } from "./vectors.js";
export type { CanonicalVector, RejectionVector } from "./vectors.js";

