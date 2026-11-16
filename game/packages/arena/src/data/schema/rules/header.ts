import { verifyHeader } from "../../layout/header.js";
import type { ValidationError } from "../../layout/result.js";
import { COORDINATE_CONVENTION } from "../../layout/types.js";
import type { LayoutRule } from "../rule-registry.js";
import { HARD_MAX_SIDE_MM, HARD_MIN_SIDE_MM } from "./support.js";

/** Rule 1 (core): version, required fields, size, config id and hash, convention, size Hard_Bounds. */
export const headerRule: LayoutRule = {
  id: "header",
  core: true,
  check(ctx): readonly ValidationError[] {
    const errors: ValidationError[] = [...verifyHeader(ctx.layout, ctx.arena)];
    const h = ctx.layout.header;
    if (h === undefined || h === null) return errors;

    if (h.coordinateConvention !== undefined && h.coordinateConvention !== COORDINATE_CONVENTION) {
      errors.push({
        code: "convention-mismatch",
        path: "header.coordinateConvention",
        message: `coordinate convention "${String(h.coordinateConvention)}" differs from "${COORDINATE_CONVENTION}"`,
      });
    }

    const size = h.arenaSize;
    if (size !== undefined && size !== null) {
      for (const field of ["width", "depth"] as const) {
        const v = size[field];
        if (typeof v === "number" && (v < HARD_MIN_SIDE_MM || v > HARD_MAX_SIDE_MM)) {
          errors.push({
            code: "size-out-of-range",
            path: `header.arenaSize.${field}`,
            message: `arena ${field} ${v} mm is outside ${HARD_MIN_SIDE_MM} to ${HARD_MAX_SIDE_MM} mm`,
          });
        }
      }
    }
    return errors;
  },
};
