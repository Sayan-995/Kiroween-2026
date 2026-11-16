import type { LayoutRule } from "../rule-registry.js";
import { boundaryRule } from "./boundary.js";
import { boundsRule } from "./bounds.js";
import { groundRule } from "./ground.js";
import { headerRule } from "./header.js";
import { placementFieldsRule } from "./placement-fields.js";

export { boundaryRule, boundsRule, groundRule, headerRule, placementFieldsRule };

/** Rules 1 to 5 in chain order. */
export const coreRules1to5: readonly LayoutRule[] = Object.freeze([
  headerRule,
  placementFieldsRule,
  boundsRule,
  groundRule,
  boundaryRule,
]);
