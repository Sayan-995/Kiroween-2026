import { HARD_COUNT_BOUNDS } from "../../config/hard-bounds.js";
import type { ValidationError } from "../../layout/result.js";
import type { LayoutRule, RuleContext } from "../rule-registry.js";
import { allowedModels, countErrors, makeError, placementsOfKind, type RuleTheme } from "./rules-6-9-support.js";

/** Two barrels or crates belong to one group when their centres are at most this far apart. */
export const COVER_GROUP_DISTANCE_MM = 2000;

export interface CoverRuleOptions {
  readonly theme?: Pick<RuleTheme, "barrel" | "crate">;
}

/** Number of groups of 2 or more items linked by centre distance, using a grid so the cost stays near linear. */
export function countCoverGroups(points: readonly { readonly x: number; readonly z: number }[]): number {
  const cell = COVER_GROUP_DISTANCE_MM;
  const parent = points.map((_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) root = parent[root] ?? root;
    let cur = i;
    while (parent[cur] !== root) {
      const next = parent[cur] ?? root;
      parent[cur] = root;
      cur = next;
    }
    return root;
  };
  const grid = new Map<string, number[]>();
  const key = (cx: number, cz: number): string => `${cx},${cz}`;
  points.forEach((p, i) => {
    const cx = Math.floor(p.x / cell);
    const cz = Math.floor(p.z / cell);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        for (const j of grid.get(key(cx + dx, cz + dz)) ?? []) {
          const q = points[j];
          if (q === undefined) continue;
          const ex = p.x - q.x;
          const ez = p.z - q.z;
          if (ex * ex + ez * ez <= cell * cell) parent[find(i)] = find(j);
        }
      }
    }
    const k = key(cx, cz);
    grid.set(k, [...(grid.get(k) ?? []), i]);
  });
  const sizes = new Map<number, number>();
  points.forEach((_, i) => {
    const r = find(i);
    sizes.set(r, (sizes.get(r) ?? 0) + 1);
  });
  return [...sizes.values()].filter((n) => n >= 2).length;
}

/** Rule 9: barrels and crates. */
export function createCoverRule(options: CoverRuleOptions = {}): LayoutRule {
  return {
    id: "cover",
    check(ctx: RuleContext): readonly ValidationError[] {
      const { layout, arena, registry } = ctx;
      const errors: ValidationError[] = [];

      const kinds = [
        { kind: "barrel", category: "barrels", theme: options.theme?.barrel },
        { kind: "crate", category: "crates", theme: options.theme?.crate },
      ] as const;
      const all: { x: number; z: number }[] = [];

      for (const g of kinds) {
        const items = placementsOfKind(layout, g.kind);
        const allowed = allowedModels(g.theme, registry, g.kind);
        errors.push(...countErrors(items.length, g.category, g.kind, "placements", arena));
        const used = new Set<string>();
        for (const { index, placement } of items) {
          const path = `placements[${index}]`;
          used.add(placement.asset);
          all.push({ x: placement.position.x, z: placement.position.z });
          if (!allowed.has(placement.asset)) {
            errors.push(
              makeError(`${g.kind}-model`, `${path}.asset`, `${g.kind} '${placement.id}' uses '${placement.asset}', which is not a theme ${g.kind} model`, placement.id),
            );
          }
          if (placement.footprint === undefined) {
            errors.push(makeError(`${g.kind}-footprint-missing`, `${path}.footprint`, `${g.kind} '${placement.id}' has no footprint`, placement.id));
          }
        }
        if (g.kind === "crate") {
          for (const model of [...allowed].sort()) {
            if (!used.has(model)) {
              errors.push(makeError("crate-model-unused", "placements", `Enabled crate model '${model}' is not used by any crate`));
            }
          }
        }
      }

      const needed = Math.max(arena.counts.coverGroups.min, HARD_COUNT_BOUNDS.coverGroups.min);
      const groups = countCoverGroups(all);
      if (groups < needed) {
        errors.push(
          makeError(
            "cover-groups",
            "placements",
            `Barrels and crates form ${groups} groups of 2 or more within ${COVER_GROUP_DISTANCE_MM} mm, expected at least ${needed}`,
          ),
        );
      }
      return errors;
    },
  };
}
