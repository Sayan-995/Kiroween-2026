import { computeEntryHash, hashHeader } from "@syncengine/log";
import type { StepFailure, VerifyContext, VerifyStep } from "./pipeline.js";

/** Checks that every entry links to its predecessor and that its stored hash is correct. */
export class HashChainStep implements VerifyStep {
  readonly name = "hash-chain";

  async run(ctx: VerifyContext): Promise<StepFailure | undefined> {
    let expectedPrev = hashHeader(ctx.hashAlgorithm, ctx.header);
    for await (const entry of ctx.entries()) {
      if (entry.prevHash !== expectedPrev) {
        return { failedAtSeq: entry.seq, reason: "prevHash does not match the preceding hash" };
      }
      let computed: string;
      try {
        computed = computeEntryHash(ctx.hashAlgorithm, entry);
      } catch {
        return { failedAtSeq: entry.seq, reason: "entry is malformed and cannot be hashed" };
      }
      if (computed !== entry.hash) {
        return { failedAtSeq: entry.seq, reason: "entry hash does not match its contents" };
      }
      expectedPrev = entry.hash;
    }
    return undefined;
  }
}
