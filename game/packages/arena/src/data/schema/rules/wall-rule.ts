import { DEFAULT_WALL_SHAPE_IDS } from "../../config/presets.js";
import type { ValidationError } from "../../layout/result.js";
import type { LayoutRule, RuleContext } from "../rule-registry.js";
import { allowedModels, countErrors, makeError, placementsOfKind, type RuleTheme } from "./rules-6-9-support.js";

export const MIN_SEGMENTS_PER_FORMATION = 2;
export const MAX_SEGMENTS_PER_FORMATION = 30;
export const MIN_DISTINCT_WALL_SHAPES = 3;
/** Allowed difference between a segment footprint and its mesh bounds, in millimetres. */
export const WALL_FOOTPRINT_TOLERANCE_MM = 100;

export interface WallRuleOptions {
  readonly theme?: Pick<RuleTheme, "wallSegments">;
  /** Shape ids the config enables. Defaults to the five built-in shapes. */
  readonly enabledShapes?: readonly string[];
  /**
   * Reads the shape id of a formation from its group name. The default reads
   * `formation-<number>-<shape id>`, for example `formation-03-ring-opening`.
   */
  readonly shapeOfFormation?: (formationId: string) => string | undefined;
}

const FORMATION_NAME = /^formation-\d+-(.+)$/;

export function defaultShapeOfFormation(formationId: string): string | undefined {
  return FORMATION_NAME.exec(formationId)?.[1];
}

/** Rule 6: wall formations. */
export function createWallRule(options: WallRuleOptions = {}): LayoutRule {
  const enabled = new Set(options.enabledShapes ?? DEFAULT_WALL_SHAPE_IDS);
  const shapeOf = options.shapeOfFormation ?? defaultShapeOfFormation;

  return {
    id: "walls",
    check(ctx: RuleContext): readonly ValidationError[] {
      const errors: ValidationError[] = [];
      const allowed = allowedModels(options.theme?.wallSegments, ctx.registry, "wall");
      const formations = new Map<string, number>();

      for (const { index, placement } of placementsOfKind(ctx.layout, "wall")) {
        const path = `placements[${index}]`;
        if (placement.group === undefined) {
          errors.push(makeError("wall-formation-missing", path, `Wall segment '${placement.id}' has no formation group`, placement.id));
          continue;
        }
        formations.set(placement.group, (formations.get(placement.group) ?? 0) + 1);

        if (!allowed.has(placement.asset)) {
          errors.push(
            makeError(
              "wall-segment-type",
              `${path}.asset`,
              `Wall segment '${placement.id}' in formation '${placement.group}' uses '${placement.asset}', which is not a theme wall segment`,
              placement.id,
            ),
          );
        }

        const fp = placement.footprint;
        if (fp === undefined) {
          errors.push(makeError("wall-footprint-missing", `${path}.footprint`, `Wall segment '${placement.id}' has no footprint`, placement.id));
          continue;
        }
        const hint = ctx.registry.get(placement.asset)?.footprintHint;
        if (fp.type !== "rect") {
          errors.push(makeError("wall-footprint-shape", `${path}.footprint`, `Wall segment '${placement.id}' footprint must be a rectangle`, placement.id));
        } else if (hint !== undefined && hint.type === "rect") {
          const meshW = 2 * Math.round(hint.halfWMm * placement.scale);
          const meshD = 2 * Math.round(hint.halfDMm * placement.scale);
          const dW = Math.abs(2 * fp.halfW - meshW);
          const dD = Math.abs(2 * fp.halfD - meshD);
          if (dW > WALL_FOOTPRINT_TOLERANCE_MM || dD > WALL_FOOTPRINT_TOLERANCE_MM) {
            errors.push(
              makeError(
                "wall-footprint-bounds",
                `${path}.footprint`,
                `Wall segment '${placement.id}' footprint ${2 * fp.halfW} x ${2 * fp.halfD} mm differs from its mesh bounds ${meshW} x ${meshD} mm by more than ${WALL_FOOTPRINT_TOLERANCE_MM} mm`,
                placement.id,
              ),
            );
          }
        }
      }

      errors.push(...countErrors(formations.size, "wallFormations", "wall-formation", "placements", ctx.arena));

      const shapes = new Set<string>();
      for (const [formation, segments] of [...formations].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        if (segments < MIN_SEGMENTS_PER_FORMATION || segments > MAX_SEGMENTS_PER_FORMATION) {
          errors.push(
            makeError(
              "wall-formation-segments",
              "placements",
              `Wall formation '${formation}' has ${segments} segments, expected ${MIN_SEGMENTS_PER_FORMATION} to ${MAX_SEGMENTS_PER_FORMATION}`,
            ),
          );
        }
        const shape = shapeOf(formation);
        if (shape === undefined) {
          errors.push(makeError("wall-formation-shape", "placements", `Wall formation '${formation}' does not name its shape`));
        } else if (!enabled.has(shape)) {
          errors.push(makeError("wall-formation-shape", "placements", `Wall formation '${formation}' has shape '${shape}', which is not enabled`));
        } else {
          shapes.add(shape);
        }
      }
      if (formations.size > 0 && shapes.size < MIN_DISTINCT_WALL_SHAPES) {
        errors.push(
          makeError(
            "wall-shape-variety",
            "placements",
            `Wall formations use ${shapes.size} distinct enabled shapes, expected at least ${MIN_DISTINCT_WALL_SHAPES} with one formation of each`,
          ),
        );
      }
      return errors;
    },
  };
}
