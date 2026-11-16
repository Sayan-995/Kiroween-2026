import { shapeOps, type Shape } from "../../geometry/index.js";
import type { Placement } from "../../layout/types.js";
import type { ValidationError } from "../../layout/result.js";
import type { LayoutRule, RuleContext } from "../rule-registry.js";
import {
  allowedModels,
  countErrors,
  distinctCount,
  makeError,
  placementsOfKind,
  type RuleTheme,
} from "./rules-6-9-support.js";

export const MIN_TREE_MODELS = 3;
export const MIN_ROCK_MODELS = 2;
export const MIN_PLANT_MODELS = 4;
export const MIN_OUTER_RING_TREES = 6;
export const MIN_TREES_BETWEEN_FORMATIONS = 4;
/** A tree is in the outer ring when max(|x| / halfWidth, |z| / halfDepth) is at least this percentage. */
export const OUTER_RING_PERCENT = 67;
/** A tree is between formations when it lies within this distance of two different formations. */
export const BETWEEN_FORMATIONS_DISTANCE_MM = 8000;

export interface NatureRuleOptions {
  readonly theme?: Pick<RuleTheme, "tree" | "rock" | "plant">;
}

/** Rule 8: trees, rocks and plants. */
export function createNatureRule(options: NatureRuleOptions = {}): LayoutRule {
  return {
    id: "nature",
    check(ctx: RuleContext): readonly ValidationError[] {
      const { layout, arena, registry } = ctx;
      const errors: ValidationError[] = [];
      const centerShapes: Shape[] = layout.header.zones.filter((z) => z.name === "center").map((z) => z.shape);

      const groups = [
        { kind: "tree", category: "trees", label: "tree", theme: options.theme?.tree, minModels: MIN_TREE_MODELS, footprint: true },
        { kind: "rock", category: "rocks", label: "rock", theme: options.theme?.rock, minModels: MIN_ROCK_MODELS, footprint: true },
        { kind: "plant", category: "plants", label: "plant", theme: options.theme?.plant, minModels: MIN_PLANT_MODELS, footprint: false },
      ] as const;

      for (const g of groups) {
        const items = placementsOfKind(layout, g.kind);
        const allowed = allowedModels(g.theme, registry, g.kind);
        errors.push(...countErrors(items.length, g.category, g.label, "placements", arena));

        const used = new Set<string>();
        for (const { index, placement } of items) {
          const path = `placements[${index}]`;
          used.add(placement.asset);
          if (!allowed.has(placement.asset)) {
            errors.push(
              makeError(`${g.label}-model`, `${path}.asset`, `${g.label} '${placement.id}' uses '${placement.asset}', which is not a theme ${g.label} model`, placement.id),
            );
          }
          if (g.footprint && placement.footprint === undefined) {
            errors.push(makeError(`${g.label}-footprint-missing`, `${path}.footprint`, `${g.label} '${placement.id}' has no footprint`, placement.id));
          }
          if (!g.footprint && placement.footprint !== undefined) {
            errors.push(makeError(`${g.label}-footprint-present`, `${path}.footprint`, `${g.label} '${placement.id}' must have no footprint`, placement.id));
          }
        }
        const required = Math.min(g.minModels, allowed.size);
        if (items.length > 0 && distinctCount(used) < required) {
          errors.push(
            makeError(
              `${g.label}-variety`,
              "placements",
              `${g.label} placements use ${distinctCount(used)} distinct models, expected at least ${required}`,
            ),
          );
        }
      }

      const trees = placementsOfKind(layout, "tree");
      const formations = new Map<string, Shape[]>();
      for (const { placement } of placementsOfKind(layout, "wall")) {
        if (placement.group === undefined || placement.footprint === undefined) continue;
        const list = formations.get(placement.group) ?? [];
        list.push(placement.footprint);
        formations.set(placement.group, list);
      }

      let outerRing = 0;
      let between = 0;
      for (const { index, placement } of trees) {
        if (inCenter(placement, centerShapes)) {
          errors.push(
            makeError("tree-in-center", `placements[${index}]`, `Tree '${placement.id}' lies in the center zone`, placement.id),
          );
        }
        const nx = Math.abs(placement.position.x) * 100;
        const nz = Math.abs(placement.position.z) * 100;
        if (nx >= OUTER_RING_PERCENT * arena.halfWidthMm || nz >= OUTER_RING_PERCENT * arena.halfDepthMm) outerRing += 1;

        const at: Shape = placement.footprint ?? { type: "circle", cx: placement.position.x, cz: placement.position.z, r: 0 };
        let near = 0;
        for (const parts of formations.values()) {
          if (parts.some((p) => shapeOps.distance(at, p) <= BETWEEN_FORMATIONS_DISTANCE_MM)) near += 1;
          if (near >= 2) break;
        }
        if (near >= 2) between += 1;
      }
      if (outerRing < MIN_OUTER_RING_TREES) {
        errors.push(makeError("tree-outer-ring", "placements", `${outerRing} trees stand in the outer ring, expected at least ${MIN_OUTER_RING_TREES}`));
      }
      if (between < MIN_TREES_BETWEEN_FORMATIONS) {
        errors.push(
          makeError("tree-between-formations", "placements", `${between} trees stand between wall formations, expected at least ${MIN_TREES_BETWEEN_FORMATIONS}`),
        );
      }
      return errors;
    },
  };
}

function inCenter(tree: Placement, centers: readonly Shape[]): boolean {
  if (tree.zone === "center") return true;
  const at: Shape = tree.footprint ?? { type: "circle", cx: tree.position.x, cz: tree.position.z, r: 0 };
  return centers.some((c) => shapeOps.overlaps(at, c));
}
