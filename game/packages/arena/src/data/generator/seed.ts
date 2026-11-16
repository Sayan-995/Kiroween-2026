import type { Result } from "../layout/result.js";
import { MAX_SEED, MIN_SEED, type GenerationError, type Seed } from "./types.js";

/** A Seed is an integer from 0 to 4294967295. Anything else returns an error and no Seed. */
export function validateSeed(value: unknown): Result<Seed, GenerationError> {
  if (typeof value !== "number" || !Number.isInteger(value) || value < MIN_SEED || value > MAX_SEED) {
    return {
      ok: false,
      errors: [
        {
          code: "invalid-seed",
          message: `seed must be an integer from ${MIN_SEED} to ${MAX_SEED}, got ${String(value)}`,
        },
      ],
    };
  }
  return { ok: true, value };
}
