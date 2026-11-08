import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import type { HashAlgorithm, Module, VerifyStep } from "@syncengine/contracts";

export const PACKAGE_NAME = "@syncengine/seed-commit";

/** Why a revealed seed failed verification. */
export type SeedFault = "no-commitment" | "mismatch";

/** Source of the revealed seed, or `undefined` while the seed is still secret. */
export type SeedReveal = () => string | undefined | Promise<string | undefined>;

/** Options for the verify step and module. */
export interface SeedCommitOptions {
  /** Supplies the revealed seed. While it returns `undefined` the step passes (not revealed yet). */
  readonly reveal: SeedReveal;
}

/**
 * Commitment to a seed: lowercase hex of the digest of the seed's UTF-8 bytes.
 * Goes into `LogHeader.seedCommitment`; the algorithm is the one named in the header.
 */
export function commitSeed(alg: HashAlgorithm, seed: string): string {
  if (typeof seed !== "string" || seed === "") throw new RangeError("seed must be a non-empty string");
  return bytesToHex(alg.digest(utf8ToBytes(seed)));
}

/** True when `seed` is the value that `commitment` was made from. */
export function verifyReveal(alg: HashAlgorithm, commitment: string, seed: string): boolean {
  if (typeof seed !== "string" || seed === "") return false;
  return commitSeed(alg, seed) === commitment.toLowerCase();
}

/** Checks a revealed seed against the header's commitment. `undefined` means it matches. */
export function checkReveal(
  alg: HashAlgorithm,
  commitment: string | undefined,
  seed: string,
): SeedFault | undefined {
  if (commitment === undefined) return "no-commitment";
  return verifyReveal(alg, commitment, seed) ? undefined : "mismatch";
}

/** Verify step: once the seed is revealed it must match the header's seed commitment. */
export function createSeedVerifyStep(options: SeedCommitOptions): VerifyStep {
  return {
    name: "seed-commit",
    async run(ctx) {
      const seed = await options.reveal();
      if (seed === undefined) return undefined;
      const fault = checkReveal(ctx.hashAlgorithm, ctx.header.seedCommitment, seed);
      if (fault === undefined) return undefined;
      return { failedAtSeq: 0, reason: `seed reveal check failed: ${fault}` };
    },
  };
}

/** Module that adds the seed reveal verify step. Writing the commitment into the header is the host's job. */
export function createSeedCommitModule(options: SeedCommitOptions): Module {
  return {
    name: "seed-commit",
    install(host) {
      host.verifyStep(createSeedVerifyStep(options));
    },
  };
}
