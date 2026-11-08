import { customPolicy } from "./custom.js";
import { ConflictError, UnknownPolicyError } from "./errors.js";
import type { ConflictDecision, ConflictInput, ConflictPolicy, RejectDecision } from "./policy.js";
import { rebasePolicy } from "./rebase.js";
import { strictPolicy } from "./strict.js";

/** A decision that lets the action go on; rejections are thrown instead. */
export type ResolvedDecision = Exclude<ConflictDecision, RejectDecision>;

export interface ConflictResolverOptions {
  /** Policies available by name. Defaults to strict, rebase and custom. */
  readonly policies?: readonly ConflictPolicy[];
  /** Policy used when an action names none. Defaults to strict. */
  readonly defaultPolicy?: string;
}

/** Picks a policy by name and applies it to one action. */
export interface ConflictResolver {
  /** Throws ConflictError when the policy rejects, UnknownPolicyError for an unknown name. */
  resolve(policy: string | undefined, input: ConflictInput): ResolvedDecision;
}

export function createConflictResolver(options: ConflictResolverOptions = {}): ConflictResolver {
  const registry = new Map<string, ConflictPolicy>();
  for (const p of options.policies ?? [strictPolicy, rebasePolicy, customPolicy]) {
    registry.set(p.name, p);
  }
  const defaultName = options.defaultPolicy ?? strictPolicy.name;

  return {
    resolve(policy, input) {
      const name = policy ?? defaultName;
      const chosen = registry.get(name);
      if (chosen === undefined) throw new UnknownPolicyError(name);
      const decision = chosen.evaluate(input);
      if (decision.kind === "reject") throw new ConflictError(decision.rejection);
      return decision;
    },
  };
}
