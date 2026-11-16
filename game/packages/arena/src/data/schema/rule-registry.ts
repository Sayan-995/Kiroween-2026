import type { ResolvedArena } from "../config/resolve.js";
import type { SpatialIndex } from "../footprint/spatial-index.js";
import type { Layout } from "../layout/index.js";
import type { ValidationError } from "../layout/result.js";
import type { AssetRegistry } from "../registry/types.js";

/** Everything a rule may read. Rules never mutate it. */
export interface RuleContext {
  readonly layout: Layout;
  readonly arena: ResolvedArena;
  readonly registry: AssetRegistry;
  /** Built once per validation by the schema when the chain needs it. */
  readonly index?: SpatialIndex;
  /** Footprint helpers shared by rules, supplied by the schema when available. */
  readonly footprints?: unknown;
}

export interface LayoutRule {
  readonly id: string;
  /** Core rules can be supplemented but never replaced or removed. */
  readonly core?: boolean;
  check(ctx: RuleContext): readonly ValidationError[];
}

/** Ids of the rules that can never be replaced or removed. */
export const CORE_RULE_IDS: readonly string[] = Object.freeze(["header", "placement-fields", "bounds", "overlap"]);

export interface RuleRegistryOptions {
  /** Appended after the built-in rules, in the given order. */
  readonly extraRules?: readonly LayoutRule[];
  /** Replace a built-in rule by id. The map key must equal the replacement id. */
  readonly replaceRules?: ReadonlyMap<string, LayoutRule>;
  /** Remove non-core built-in rules by id. */
  readonly removeRules?: readonly string[];
}

export type RuleRegistryErrorCode =
  | "duplicate-rule-id"
  | "core-rule-replaced"
  | "core-rule-removed"
  | "unknown-rule-id"
  | "replacement-id-mismatch";

export class RuleRegistryError extends Error {
  readonly code: RuleRegistryErrorCode;
  readonly ruleId: string;
  constructor(code: RuleRegistryErrorCode, ruleId: string, message: string) {
    super(message);
    this.name = "RuleRegistryError";
    this.code = code;
    this.ruleId = ruleId;
  }
}

export class DuplicateRuleIdError extends RuleRegistryError {
  constructor(ruleId: string) {
    super("duplicate-rule-id", ruleId, `Duplicate rule id '${ruleId}'`);
    this.name = "DuplicateRuleIdError";
  }
}

export class CoreRuleModificationError extends RuleRegistryError {
  constructor(code: "core-rule-replaced" | "core-rule-removed", ruleId: string) {
    const verb = code === "core-rule-replaced" ? "replaced" : "removed";
    super(code, ruleId, `Core rule '${ruleId}' cannot be ${verb}`);
    this.name = "CoreRuleModificationError";
  }
}

const isCore = (rule: LayoutRule): boolean => rule.core === true || CORE_RULE_IDS.includes(rule.id);

/**
 * Builds an immutable ordered rule list: the built-in rules (passed in), with replacements applied
 * by id in place, then the extra rules appended. Each call builds its own list, so nothing is shared
 * between registries.
 */
export function createRuleRegistry(
  builtInRules: readonly LayoutRule[],
  options: RuleRegistryOptions = {},
): readonly LayoutRule[] {
  const { extraRules = [], replaceRules, removeRules = [] } = options;

  const seen = new Set<string>();
  for (const rule of [...builtInRules, ...extraRules]) {
    if (seen.has(rule.id)) throw new DuplicateRuleIdError(rule.id);
    seen.add(rule.id);
  }

  const builtInById = new Map(builtInRules.map((r) => [r.id, r] as const));

  for (const [id, replacement] of replaceRules ?? []) {
    const original = builtInById.get(id);
    if ((original !== undefined && isCore(original)) || CORE_RULE_IDS.includes(id)) {
      throw new CoreRuleModificationError("core-rule-replaced", id);
    }
    if (original === undefined) {
      throw new RuleRegistryError("unknown-rule-id", id, `Cannot replace unknown rule '${id}'`);
    }
    if (replacement.id !== id) {
      throw new RuleRegistryError(
        "replacement-id-mismatch",
        id,
        `Replacement for '${id}' has id '${replacement.id}'`,
      );
    }
  }

  const removed = new Set<string>();
  for (const id of removeRules) {
    const original = builtInById.get(id);
    if ((original !== undefined && isCore(original)) || CORE_RULE_IDS.includes(id)) {
      throw new CoreRuleModificationError("core-rule-removed", id);
    }
    if (original === undefined) {
      throw new RuleRegistryError("unknown-rule-id", id, `Cannot remove unknown rule '${id}'`);
    }
    removed.add(id);
  }

  const ordered: LayoutRule[] = [];
  for (const rule of builtInRules) {
    if (removed.has(rule.id)) continue;
    ordered.push(replaceRules?.get(rule.id) ?? rule);
  }
  ordered.push(...extraRules);
  return Object.freeze(ordered);
}

/** Runs every rule in order without stopping at the first error and returns the full list. */
export function runRules(rules: readonly LayoutRule[], ctx: RuleContext): readonly ValidationError[] {
  const errors: ValidationError[] = [];
  for (const rule of rules) errors.push(...rule.check(ctx));
  return errors;
}
