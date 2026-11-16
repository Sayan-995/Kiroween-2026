import type { ArenaConfig, ConfigError } from "../../ports/arena-config.js";
import type { Layout } from "../layout/index.js";
import type { Result, ValidationError } from "../layout/result.js";
import { configDepsFor, prepareArena } from "./prepare.js";
import { createInitialState, runStages, toLayout, type Stage } from "./pipeline.js";
import { createRng } from "./rng.js";
import { validateSeed } from "./seed.js";
import { bushStage, createCoverStage, createFoundationStages, createNatureStage, createWallStage } from "./stages/index.js";
import type { GenerationError, Generator, GeneratorOptions, Seed } from "./types.js";

/** Number of rule errors named in a failure message. */
const MESSAGE_ERROR_LIMIT = 3;

function describeErrors(errors: readonly ValidationError[]): string {
  const shown = errors.slice(0, MESSAGE_ERROR_LIMIT).map((e) => `${e.code} (${e.message})`);
  const more = errors.length > shown.length ? `, and ${errors.length - shown.length} more` : "";
  return `${shown.join("; ")}${more}`;
}

/**
 * Build the Generator. Everything it depends on arrives in `options`; it keeps no state between calls.
 *
 * `generate(seed, config?)` validates the config (the complete error list comes back and nothing is
 * built when it is invalid), then runs zones, ground, boundary, header, walls, bushes, cover and nature
 * stages and the whole rule chain, including injected rules, on the result. A stage that cannot place
 * its items throws, and a Layout that breaks a rule is dropped; both start the next attempt, which uses
 * the same Seed with the PRNG jumped once more. After `generation.maxAttempts` failures the result is
 * a GenerationError that names the cause of the last one.
 */
export function createGenerator(options: GeneratorOptions): Generator {
  const { registry, hasher, layoutSchema, wallShapes, zoneLayouts } = options;
  const deps = configDepsFor(registry, wallShapes, zoneLayouts);
  const stages: readonly Stage[] = Object.freeze([
    ...createFoundationStages(zoneLayouts),
    createWallStage({ wallShapes, registry }),
    bushStage,
    createCoverStage({ registry }),
    createNatureStage({ registry }),
  ]);

  return {
    generate(seed: Seed, config?: ArenaConfig): Result<Layout, GenerationError | ConfigError> {
      const checkedSeed = validateSeed(seed);
      if (!checkedSeed.ok) return checkedSeed;
      const prepared = prepareArena(config, deps, hasher);
      if (!prepared.ok) return prepared;
      const { config: checked, arena } = prepared.value;

      const attempts = checked.generation.maxAttempts;
      let failure: GenerationError = { code: "attempts-exhausted", message: "no attempt ran" };
      // A budget failure is reported in preference to a later, unrelated one: no reseed can cure it.
      let budgetFailure: GenerationError | undefined;
      for (let attempt = 0; attempt < attempts; attempt += 1) {
        let layout: Layout;
        try {
          layout = toLayout(runStages(stages, createInitialState(checked, arena, seed), createRng(seed, attempt)));
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          failure = { code: "attempts-exhausted", message: `attempt ${attempt + 1} of ${attempts} failed: ${reason}`, attempt };
          continue;
        }
        const errors = layoutSchema.validate(layout, checked);
        if (errors.length === 0) return { ok: true, value: layout };
        const overBudget = errors.some((e) => e.code === "triangle-budget-exceeded");
        failure = {
          code: overBudget ? "budget-exceeded" : "validation-failed",
          message: `attempt ${attempt + 1} of ${attempts} broke ${errors.length} rule(s): ${describeErrors(errors)}`,
          attempt,
          errors,
        };
        if (overBudget) budgetFailure = failure;
      }
      const cause = budgetFailure ?? failure;
      return {
        ok: false,
        errors: [{ ...cause, message: `generation gave up after ${attempts} attempts; ${cause.message}` }],
      };
    },
  };
}
