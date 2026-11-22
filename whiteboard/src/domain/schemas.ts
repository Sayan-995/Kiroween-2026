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
  return kind === "rectangle" || kind === "ellipse" || kind === "sticky_note" || kind === "connector";
}

export const createShapeSchema: Schema = {
  safeParse(val: unknown): SchemaResult {
    if (!isRecord(val)) return fail("payload must be an object");
    const shape = val.shape;
    if (!isRecord(shape)) return fail("shape must be an object");
    if (!isNonEmptyString(shape.id)) return fail("shape.id must be a non-empty string");
    if (!isValidKind(shape.kind)) return fail("shape.kind must be rectangle, ellipse, sticky_note, or connector");
    if (!isSafeInteger(shape.x) || !isSafeInteger(shape.y)) return fail("shape.x and shape.y must be safe integers");
    if (!isSafeInteger(shape.width) || shape.width <= 0) return fail("shape.width must be a positive integer");
    if (!isSafeInteger(shape.height) || shape.height <= 0) return fail("shape.height must be a positive integer");
    if (!isNonEmptyString(shape.color)) return fail("shape.color must be a non-empty string");
    if (shape.label !== undefined && typeof shape.label !== "string") return fail("shape.label must be a string");

    if (shape.kind === "connector") {
      if (!isNonEmptyString(shape.fromShapeId) || !isNonEmptyString(shape.toShapeId)) {
        return fail("connector shape requires fromShapeId and toShapeId");
      }
      if (shape.style !== undefined && shape.style !== "solid" && shape.style !== "dashed") {
        return fail("connector style must be solid or dashed");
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
  delete_shape: deleteShapeSchema,
  restore_shape: restoreShapeSchema,
  claim_element: claimElementSchema,
  release_element: releaseElementSchema,
  restore_board: restoreBoardSchema,
} as const;
