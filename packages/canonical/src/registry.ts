/**
 * Hash algorithm registry: names from the log header resolve to algorithm
 * implementations. Instance-based: no module-level mutable state.
 */
import type { HashAlgorithm } from "@syncengine/contracts";
import { canonicalize } from "./jcs.js";
import type { CanonicalValue } from "./jcs.js";
import { createSha256 } from "./sha256.js";

export type HashRegistryErrorCode = "UNKNOWN_ALGORITHM" | "DUPLICATE_ALGORITHM";

/** Defined registry failure. `code` is stable; `algorithm` is the offending name. */
export class HashRegistryError extends Error {
  readonly code: HashRegistryErrorCode;
  readonly algorithm: string;
  constructor(code: HashRegistryErrorCode, algorithm: string) {
    super(
      code === "UNKNOWN_ALGORITHM"
        ? `hash registry: unknown algorithm "${algorithm}"`
        : `hash registry: algorithm "${algorithm}" is already registered`,
    );
    this.name = "HashRegistryError";
    this.code = code;
    this.algorithm = algorithm;
  }
}

export class HashAlgorithmRegistry {
  private readonly algorithms = new Map<string, HashAlgorithm>();

  /** Registers `algorithm` under its own name. Throws on duplicates. */
  register(algorithm: HashAlgorithm): this {
    if (this.algorithms.has(algorithm.name)) {
      throw new HashRegistryError("DUPLICATE_ALGORITHM", algorithm.name);
    }
    this.algorithms.set(algorithm.name, algorithm);
    return this;
  }

  /** Resolves an algorithm by name. Throws for unknown names. */
  get(name: string): HashAlgorithm {
    const found = this.algorithms.get(name);
    if (found === undefined) throw new HashRegistryError("UNKNOWN_ALGORITHM", name);
    return found;
  }

  has(name: string): boolean {
    return this.algorithms.has(name);
  }

  /** Registered names in registration order. */
  names(): readonly string[] {
    return [...this.algorithms.keys()];
  }
}

/** A fresh registry with SHA-256 registered. */
export function createDefaultHashRegistry(): HashAlgorithmRegistry {
  return new HashAlgorithmRegistry().register(createSha256());
}

/** Lowercase hex encoding of `bytes`. */
export function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const b of bytes) out += (b < 16 ? "0" : "") + b.toString(16);
  return out;
}

/** Digest of the canonical bytes of `value`. */
export function hashCanonical(alg: HashAlgorithm, value: CanonicalValue): Uint8Array {
  return alg.digest(canonicalize(value));
}

/** Lowercase hex digest of the canonical bytes of `value`. */
export function hashCanonicalHex(alg: HashAlgorithm, value: CanonicalValue): string {
  return toHex(hashCanonical(alg, value));
}
