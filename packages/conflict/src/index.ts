export const PACKAGE_NAME = "@syncengine/conflict";

export type {
  ChangeLookup,
  ConflictDecision,
  ConflictInput,
  ConflictPolicy,
  ObservedChange,
  ProceedDecision,
  ProceedWithConflictDecision,
  RebaseDecision,
  RebaseRecord,
  RejectDecision,
} from "./policy.js";
export { customPolicy } from "./custom.js";
export { ConflictError, UnknownPolicyError } from "./errors.js";
export { resolveTouchedPaths } from "./paths.js";
export { rebasePolicy } from "./rebase.js";
export { createConflictResolver } from "./resolver.js";
export type { ConflictResolver, ConflictResolverOptions, ResolvedDecision } from "./resolver.js";
export { strictPolicy } from "./strict.js";
