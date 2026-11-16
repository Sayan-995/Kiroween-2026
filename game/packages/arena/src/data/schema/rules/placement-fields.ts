import type { ValidationError } from "../../layout/result.js";
import type { LayoutRule } from "../rule-registry.js";
import { placementError } from "./support.js";

const MAX_ID_LENGTH = 64;
const MAX_SCALE = 100;

function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Rule 2 (core): id, unique ids, known asset, allowed Kind, scale, yaw and position. */
export const placementFieldsRule: LayoutRule = {
  id: "placement-fields",
  core: true,
  check(ctx): readonly ValidationError[] {
    const errors: ValidationError[] = [];
    const seen = new Set<string>();
    ctx.layout.placements.forEach((p, i) => {
      const id = p.id;
      if (typeof id !== "string" || id.length < 1 || id.length > MAX_ID_LENGTH) {
        errors.push(placementError(i, p, "id-invalid", `id must be 1 to ${MAX_ID_LENGTH} characters`, "id"));
      } else if (seen.has(id)) {
        errors.push(placementError(i, p, "duplicate-id", `duplicate placement id "${id}"`, "id"));
      } else {
        seen.add(id);
      }

      const entry = typeof p.asset === "string" ? ctx.registry.get(p.asset) : undefined;
      if (entry === undefined) {
        errors.push(placementError(i, p, "unknown-asset", `asset "${String(p.asset)}" is not in the registry`, "asset"));
      } else if (!entry.placementKinds.includes(p.kind)) {
        errors.push(
          placementError(i, p, "kind-not-allowed", `kind "${String(p.kind)}" is not allowed for asset "${p.asset}"`, "kind"),
        );
      }

      if (!isFiniteNumber(p.scale) || !(p.scale > 0) || p.scale > MAX_SCALE) {
        errors.push(placementError(i, p, "scale-out-of-range", `scale must be above 0 and at most ${MAX_SCALE}`, "scale"));
      }
      if (!isFiniteNumber(p.yaw) || p.yaw < 0 || p.yaw >= 360) {
        errors.push(placementError(i, p, "yaw-out-of-range", "yaw must be at least 0 and below 360", "yaw"));
      }
      const pos = p.position;
      if (pos === undefined || pos === null || !isFiniteNumber(pos.x) || !isFiniteNumber(pos.y) || !isFiniteNumber(pos.z)) {
        errors.push(placementError(i, p, "position-invalid", "position x, y and z must be finite numbers", "position"));
      }
    });
    return errors;
  },
};
