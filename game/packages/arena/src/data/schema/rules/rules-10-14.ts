import type { LayoutRule } from "../rule-registry.js";
import { createBudgetRule } from "./budget-rule.js";
import { createCenterRule } from "./center-rule.js";
import { createNetworkRule } from "./network-rule.js";
import { createOverlapRule, type RuleOptions } from "./overlap-rule.js";
import { createReachabilityRule } from "./reachability-rule.js";

export { createBudgetRule } from "./budget-rule.js";
export { createCenterRule } from "./center-rule.js";
export { createNetworkRule } from "./network-rule.js";
export { createOverlapRule, type RuleOptions } from "./overlap-rule.js";
export { createReachabilityRule } from "./reachability-rule.js";

/** Rules 10 to 14 in chain order: overlap, center, network, reachability, budget. */
export function createRules10to14(options: RuleOptions = {}): readonly LayoutRule[] {
  return Object.freeze([
    createOverlapRule(options),
    createCenterRule(options),
    createNetworkRule(options),
    createReachabilityRule(options),
    createBudgetRule(),
  ]);
}
