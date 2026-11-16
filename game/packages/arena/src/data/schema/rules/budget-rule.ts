import type { ValidationError } from "../../layout/result.js";
import type { LayoutRule, RuleContext } from "../rule-registry.js";

/** Rule 14: the registry triangle sum over all Placements stays within the configured Triangle_Budget. */
export function createBudgetRule(): LayoutRule {
  return {
    id: "budget",
    check(ctx: RuleContext): readonly ValidationError[] {
      let total = 0;
      for (const p of ctx.layout.placements) total += ctx.registry.get(p.asset)?.triangles ?? 0;
      if (total <= ctx.arena.triangleBudget) return [];
      return [
        {
          code: "triangle-budget-exceeded",
          path: "placements",
          message: `Layout needs ${total} triangles, over the Triangle_Budget of ${ctx.arena.triangleBudget}`,
        },
      ];
    },
  };
}
