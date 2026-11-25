import type { Schema, SchemaResult } from "@syncengine/contracts";
import type { ShapeKind } from "./types.js";

const ok: SchemaResult = { success: true };
const fail = (message: string): SchemaResult => ({ success: false, message });

function isRecord(val: unknown): val is Record<string, unknown> {
  return typeof val === "object" && val !== null && !Array.isArray(val);
}

function isSafeInteger(val: unknown): val is number {
  return typeof val === "number" && Number.isSafeInteger(val);
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === "string" && val.length > 0;
}

function isValidKind(kind: unknown): kind is ShapeKind {
  return kind === "rectangle" || kind === "ellipse" || kind === "sticky_note" || kind === "text" || kind === "connector" || kind === "freedraw";
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
const isColor = (val: unknown): boolean => val === "transparent" || (typeof val === "string" && COLOR.test(val));
const STYLE_KEYS = ["strokeColor", "strokeWidth", "strokeStyle", "opacity"] as const;

/** Checks the optional style fields; returns an error message, or undefined when they are valid. */
function styleError(val: Record<string, unknown>): string | undefined {
  if (val.strokeColor !== undefined && !isColor(val.strokeColor)) return "strokeColor must be #rrggbb or transparent";
  if (val.strokeWidth !== undefined && (!isSafeInteger(val.strokeWidth) || val.strokeWidth < 1 || val.strokeWidth > 20)) {
    return "strokeWidth must be an integer from 1 to 20";
  }
  if (val.strokeStyle !== undefined && val.strokeStyle !== "solid" && val.strokeStyle !== "dashed" && val.strokeStyle !== "dotted") {
    return "strokeStyle must be solid, dashed or dotted";
  }
  if (val.opacity !== undefined && (!isSafeInteger(val.opacity) || val.opacity < 0 || val.opacity > 100)) {
    return "opacity must be an integer from 0 to 100";
  }
  return undefined;
}

export const createShapeSchema: Schema = {
  safeParse(val: unknown): SchemaResult {
    if (!isRecord(val)) return fail("payload must be an object");
    const shape = val.shape;
    if (!isRecord(shape)) return fail("shape must be an object");
    if (!isNonEmptyString(shape.id)) return fail("shape.id must be a non-empty string");
    if (!isValidKind(shape.kind)) return fail("shape.kind must be rectangle, ellipse, sticky_note, text, connector, or freedraw");
    if (!isSafeInteger(shape.x) || !isSafeInteger(shape.y)) return fail("shape.x and shape.y must be safe integers");
    if (!isSafeInteger(shape.width) || shape.width <= 0) return fail("shape.width must be a positive integer");
    if (!isSafeInteger(shape.height) || shape.height <= 0) return fail("shape.height must be a positive integer");
    if (!isNonEmptyString(shape.color)) return fail("shape.color must be a non-empty string");
    if (shape.label !== undefined && typeof shape.label !== "string") return fail("shape.label must be a string");
    const badStyle = styleError(shape);
    if (badStyle) return fail(`shape.${badStyle}`);

    if (shape.kind === "connector") {
      if (!isNonEmptyString(shape.fromShapeId) || !isNonEmptyString(shape.toShapeId)) {
        return fail("connector shape requires fromShapeId and toShapeId");
      }
      if (shape.style !== undefined && shape.style !== "solid" && shape.style !== "dashed") {
        return fail("connector style must be solid or dashed");
      }
      const sides = ["top", "right", "bottom", "left"];
      if (shape.fromAnchor !== undefined && !sides.includes(shape.fromAnchor as string)) return fail("fromAnchor must be top, right, bottom or left");
      if (shape.toAnchor !== undefined && !sides.includes(shape.toAnchor as string)) return fail("toAnchor must be top, right, bottom or left");
    }

    if (shape.kind === "freedraw" && shape.points !== undefined) {
      if (!Array.isArray(shape.points)) return fail("freedraw points must be an array");
      for (const pt of shape.points) {
        if (!isRecord(pt) || !isSafeInteger(pt.x) || !isSafeInteger(pt.y)) {
          return fail("freedraw points must have safe integer x and y");
        }
      }
    }

    return ok;
  },
};

export const moveShapeSchema: Schema = {
  safeParse(val: unknown): SchemaResult {
    if (!isRecord(val)) return fail("payload must be an object");
    if (!isNonEmptyString(val.id)) return fail("id must be a non-empty string");
    if (!isSafeInteger(val.dx) || !isSafeInteger(val.dy)) return fail("dx and dy must be safe integers");
    return ok;
  },
};

export const resizeShapeSchema: Schema = {
  safeParse(val: unknown): SchemaResult {
    if (!isRecord(val)) return fail("payload must be an object");
    if (!isNonEmptyString(val.id)) return fail("id must be a non-empty string");
    if (!isSafeInteger(val.width) || val.width <= 0) return fail("width must be a positive integer");
    if (!isSafeInteger(val.height) || val.height <= 0) return fail("height must be a positive integer");
    if (val.x !== undefined && !isSafeInteger(val.x)) return fail("x must be a safe integer");
    if (val.y !== undefined && !isSafeInteger(val.y)) return fail("y must be a safe integer");
    return ok;
  },
};

export const labelShapeSchema: Schema = {
  safeParse(val: unknown): SchemaResult {
    if (!isRecord(val)) return fail("payload must be an object");
    if (!isNonEmptyString(val.id)) return fail("id must be a non-empty string");
    if (typeof val.label !== "string") return fail("label must be a string");
    return ok;
  },
};

export const styleShapeSchema: Schema = {
  safeParse(val: unknown): SchemaResult {
    if (!isRecord(val)) return fail("payload must be an object");
    if (!isNonEmptyString(val.id)) return fail("id must be a non-empty string");
    if (val.color !== undefined && !isColor(val.color)) return fail("color must be #rrggbb or transparent");
    const badStyle = styleError(val);
    if (badStyle) return fail(badStyle);
    if (val.color === undefined && STYLE_KEYS.every((k) => val[k] === undefined)) return fail("style_shape needs at least one field");
    return ok;
  },
};

export const idOnlySchema: Schema = {
  safeParse(val: unknown): SchemaResult {
    if (!isRecord(val)) return fail("payload must be an object");
    if (!isNonEmptyString(val.id)) return fail("id must be a non-empty string");
    return ok;
  },
};

export const deleteShapeSchema: Schema = idOnlySchema;
export const restoreShapeSchema: Schema = idOnlySchema;
export const claimElementSchema: Schema = idOnlySchema;
export const releaseElementSchema: Schema = idOnlySchema;

export const restoreBoardSchema: Schema = {
  safeParse(val: unknown): SchemaResult {
    if (!isRecord(val)) return fail("payload must be an object");
    if (!isSafeInteger(val.targetSeq) || val.targetSeq < 0) return fail("targetSeq must be a non-negative integer");
    const snapshot = val.snapshotState;
    if (!isRecord(snapshot)) return fail("snapshotState must be an object");
    if (!isRecord(snapshot.shapes)) return fail("snapshotState.shapes must be an object");
    if (!isRecord(snapshot.claims)) return fail("snapshotState.claims must be an object");
    if (!isRecord(snapshot.deletedShapes)) return fail("snapshotState.deletedShapes must be an object");
    for (const pool of ["shapes", "deletedShapes"] as const) {
      for (const [key, shape] of Object.entries(snapshot[pool] as Record<string, unknown>)) {
        const res = createShapeSchema.safeParse({ shape });
        if (!res.success) return fail(`snapshotState.${pool}.${key}: ${res.message}`);
        if ((shape as { id: string }).id !== key) return fail(`snapshotState.${pool}.${key}: key must equal shape.id`);
      }
    }
    return ok;
  },
};

export const whiteboardSchemas = {
  create_shape: createShapeSchema,
  move_shape: moveShapeSchema,
  resize_shape: resizeShapeSchema,
  label_shape: labelShapeSchema,
  style_shape: styleShapeSchema,
  delete_shape: deleteShapeSchema,
  restore_shape: restoreShapeSchema,
  claim_element: claimElementSchema,
  release_element: releaseElementSchema,
  restore_board: restoreBoardSchema,
} as const;
