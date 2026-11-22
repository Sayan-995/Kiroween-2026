import type { AppDefinition, Context, Result } from "@syncengine/contracts";
import type { Shape, WhiteboardAction, WhiteboardState } from "./types.js";
import { whiteboardSchemas } from "./schemas.js";

const ok: Result = { ok: true };
const fail = (message: string): Result => ({ ok: false, message });

/** Maximum duration in logical time a claim remains valid without renewal (60 seconds). */
export const CLAIM_TTL = 60_000;

export function isClaimActive(claim: { actor: string; seq: number; time: number } | undefined, ctx: Pick<Context, "time">): boolean {
  if (!claim) return false;
  return ctx.time - claim.time <= CLAIM_TTL;
}

function canModifyShape(state: WhiteboardState, id: string, ctx: Context): Result {
  const shape = state.shapes[id];
  if (!shape) return fail(`shape '${id}' does not exist`);

  const claim = state.claims[id];
  if (isClaimActive(claim, ctx) && claim!.actor !== ctx.actor && ctx.role !== "host") {
    return fail(`shape '${id}' is claimed by ${claim!.actor}`);
  }
  return ok;
}

export const whiteboardApp: AppDefinition<WhiteboardState, WhiteboardAction> = {
  id: "whiteboard",
  // 2: resize_shape may carry a new top-left (x, y). 3: text shapes, style fields and style_shape.
  // 4: connectors may name the side each end attaches to. Entries written by earlier versions replay unchanged.
  version: 4,

  actions: {
    create_shape: {
      policy: "rebase",
      schema: whiteboardSchemas.create_shape,
      paths: (p) => [`/shapes/${(p as { shape: Shape }).shape.id}`],
    },
    move_shape: {
      policy: "rebase",
      schema: whiteboardSchemas.move_shape,
      paths: (p) => [`/shapes/${(p as { id: string }).id}`],
    },
    resize_shape: {
      policy: "rebase",
      schema: whiteboardSchemas.resize_shape,
      paths: (p) => [`/shapes/${(p as { id: string }).id}`],
    },
    label_shape: {
      policy: "rebase",
      schema: whiteboardSchemas.label_shape,
      paths: (p) => [`/shapes/${(p as { id: string }).id}`],
    },
    style_shape: {
      policy: "rebase",
      schema: whiteboardSchemas.style_shape,
      paths: (p) => [`/shapes/${(p as { id: string }).id}`],
    },
    delete_shape: {
      policy: "rebase",
      schema: whiteboardSchemas.delete_shape,
      paths: (p) => [`/shapes/${(p as { id: string }).id}`],
    },
    restore_shape: {
      policy: "rebase",
      schema: whiteboardSchemas.restore_shape,
      paths: (p) => [`/shapes/${(p as { id: string }).id}`],
    },
    claim_element: {
      policy: "rebase",
      schema: whiteboardSchemas.claim_element,
      paths: (p) => [`/claims/${(p as { id: string }).id}`],
    },
    release_element: {
      policy: "rebase",
      schema: whiteboardSchemas.release_element,
      paths: (p) => [`/claims/${(p as { id: string }).id}`],
    },
    restore_board: {
      policy: "strict",
      schema: whiteboardSchemas.restore_board,
      paths: () => ["/"],
    },
  },

  initialState(): WhiteboardState {
    return {
      shapes: {},
      claims: {},
      deletedShapes: {},
    };
  },

  validate(state: WhiteboardState, action: WhiteboardAction, ctx: Context): Result {
    switch (action.type) {
      case "create_shape": {
        const { shape } = action.payload;
        if (state.shapes[shape.id]) {
          return fail(`shape with id '${shape.id}' already exists`);
        }
        if (shape.kind === "connector") {
          if (!state.shapes[shape.fromShapeId]) {
            return fail(`connector start shape '${shape.fromShapeId}' does not exist`);
          }
          if (!state.shapes[shape.toShapeId]) {
            return fail(`connector end shape '${shape.toShapeId}' does not exist`);
          }
        }
        return ok;
      }

      case "move_shape":
      case "resize_shape":
      case "label_shape":
      case "style_shape":
      case "delete_shape": {
        return canModifyShape(state, action.payload.id, ctx);
      }

      case "claim_element": {
        const { id } = action.payload;
        if (!state.shapes[id]) return fail(`shape '${id}' does not exist`);
        const claim = state.claims[id];
        if (isClaimActive(claim, ctx) && claim!.actor !== ctx.actor && ctx.role !== "host") {
          return fail(`shape '${id}' is already claimed by ${claim!.actor}`);
        }
        return ok;
      }

      case "release_element": {
        const { id } = action.payload;
        const claim = state.claims[id];
        if (!claim) return ok; // Releasing an unclaimed shape is a safe no-op
        if (claim.actor !== ctx.actor && ctx.role !== "host") {
          return fail(`claim on '${id}' is held by ${claim.actor}`);
        }
        return ok;
      }

      case "restore_shape": {
        const { id } = action.payload;
        if (!state.deletedShapes[id]) {
          return fail(`shape '${id}' is not in deleted pool`);
        }
        return ok;
      }

      case "restore_board": {
        if (ctx.role !== "host") {
          return fail("only the room host can restore the whiteboard");
        }
        return ok;
      }
    }
  },

  apply(state: WhiteboardState, action: WhiteboardAction, ctx: Context): WhiteboardState {
    switch (action.type) {
      case "create_shape": {
        const { shape } = action.payload;
        const createdShape: Shape = {
          ...shape,
          createdAt: ctx.time,
          createdBy: ctx.actor,
        };
        const nextDeleted = { ...state.deletedShapes };
        delete nextDeleted[shape.id];
        return {
          ...state,
          shapes: { ...state.shapes, [shape.id]: createdShape },
          deletedShapes: nextDeleted,
        };
      }

      case "move_shape": {
        const { id, dx, dy } = action.payload;
        const shape = state.shapes[id];
        if (!shape) return state;
        const updated: Shape = {
          ...shape,
          x: shape.x + dx,
          y: shape.y + dy,
        };
        const nextClaims = state.claims[id]?.actor === ctx.actor
          ? { ...state.claims, [id]: { actor: ctx.actor, seq: ctx.seq, time: ctx.time } }
          : state.claims;
        return {
          ...state,
          shapes: { ...state.shapes, [id]: updated },
          claims: nextClaims,
        };
      }

      case "resize_shape": {
        const { id, width, height, x, y } = action.payload;
        const shape = state.shapes[id];
        if (!shape) return state;
        const updated: Shape = { ...shape, width, height, x: x ?? shape.x, y: y ?? shape.y };
        return {
          ...state,
          shapes: { ...state.shapes, [id]: updated },
        };
      }

      case "label_shape": {
        const { id, label } = action.payload;
        const shape = state.shapes[id];
        if (!shape) return state;
        const updated: Shape = { ...shape, label };
        return {
          ...state,
          shapes: { ...state.shapes, [id]: updated },
        };
      }

      case "style_shape": {
        const { id, ...style } = action.payload;
        const shape = state.shapes[id];
        if (!shape) return state;
        // Only fields present in the payload change; the schema rejects anything else.
        const updated = { ...shape, ...style } as Shape;
        return { ...state, shapes: { ...state.shapes, [id]: updated } };
      }

      case "delete_shape": {
        const { id } = action.payload;
        const shape = state.shapes[id];
        if (!shape) return state;

        const nextShapes = { ...state.shapes };
        delete nextShapes[id];

        const nextClaims = { ...state.claims };
        delete nextClaims[id];

        return {
          ...state,
          shapes: nextShapes,
          claims: nextClaims,
          deletedShapes: { ...state.deletedShapes, [id]: shape },
        };
      }

      case "restore_shape": {
        const { id } = action.payload;
        const shape = state.deletedShapes[id];
        if (!shape) return state;

        const nextDeleted = { ...state.deletedShapes };
        delete nextDeleted[id];

        return {
          ...state,
          shapes: { ...state.shapes, [id]: shape },
          deletedShapes: nextDeleted,
        };
      }

      case "claim_element": {
        const { id } = action.payload;
        return {
          ...state,
          claims: {
            ...state.claims,
            [id]: { actor: ctx.actor, seq: ctx.seq, time: ctx.time },
          },
        };
      }

      case "release_element": {
        const { id } = action.payload;
        const nextClaims = { ...state.claims };
        delete nextClaims[id];
        return {
          ...state,
          claims: nextClaims,
        };
      }

      case "restore_board": {
        const { snapshotState } = action.payload;
        return {
          shapes: { ...snapshotState.shapes },
          claims: {}, // Claims are cleared on full board restore
          deletedShapes: { ...snapshotState.deletedShapes },
        };
      }
    }
  },

  describe(action: WhiteboardAction): string {
    switch (action.type) {
      case "create_shape":
        return `create ${action.payload.shape.kind} '${action.payload.shape.id}'`;
      case "move_shape":
        return `move '${action.payload.id}' by (${action.payload.dx}, ${action.payload.dy})`;
      case "resize_shape":
        return `resize '${action.payload.id}' to ${action.payload.width}x${action.payload.height}${
          action.payload.x !== undefined || action.payload.y !== undefined
            ? ` at (${action.payload.x ?? "-"}, ${action.payload.y ?? "-"})`
            : ""
        }`;
      case "label_shape":
        return `label '${action.payload.id}' as "${action.payload.label}"`;
      case "style_shape": {
        const { id, ...style } = action.payload;
        return `style '${id}' ${Object.entries(style).map(([k, v]) => `${k}=${String(v)}`).join(" ")}`;
      }
      case "delete_shape":
        return `delete '${action.payload.id}'`;
      case "restore_shape":
        return `restore deleted shape '${action.payload.id}'`;
      case "claim_element":
        return `claim '${action.payload.id}'`;
      case "release_element":
        return `release claim on '${action.payload.id}'`;
      case "restore_board":
        return `restore board to seq ${action.payload.targetSeq}`;
    }
  },
};
