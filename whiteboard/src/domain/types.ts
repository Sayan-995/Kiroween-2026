import type { ActorId, LogicalTime, Seq } from "@syncengine/contracts";

export type GeometricShapeKind = "rectangle" | "ellipse" | "sticky_note" | "text" | "freedraw";
export type StrokeStyle = "solid" | "dashed" | "dotted";

/** Optional look of a shape (app version 3). `color` stays the fill; absent fields render with the old defaults. */
export interface ShapeStyle {
  readonly strokeColor?: string;
  readonly strokeWidth?: number;
  readonly strokeStyle?: StrokeStyle;
  /** Whole percent, 0 to 100 (rules never use floats). */
  readonly opacity?: number;
}
export type ShapeKind = GeometricShapeKind | "connector";

export interface BaseShape extends ShapeStyle {
  readonly id: string;
  readonly kind: GeometricShapeKind;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly color: string;
  readonly label?: string;
  readonly points?: ReadonlyArray<{ readonly x: number; readonly y: number }>;
  readonly createdAt: LogicalTime;
  readonly createdBy: ActorId;
}

/** Side of a shape a connector end attaches to (app version 4). Absent: the facing side, chosen when drawn. */
export type AnchorSide = "top" | "right" | "bottom" | "left";

export interface ConnectorShape extends Omit<BaseShape, "kind"> {
  readonly kind: "connector";
  readonly fromShapeId: string;
  readonly toShapeId: string;
  readonly fromAnchor?: AnchorSide;
  readonly toAnchor?: AnchorSide;
  readonly style?: "solid" | "dashed";
}

export type Shape = BaseShape | ConnectorShape;

export interface ElementClaim {
  readonly actor: ActorId;
  readonly seq: Seq;
  readonly time: LogicalTime;
}

export interface WhiteboardState {
  readonly shapes: Readonly<Record<string, Shape>>;
  readonly claims: Readonly<Record<string, ElementClaim>>;
  readonly deletedShapes: Readonly<Record<string, Shape>>;
}

export interface CreateShapePayload {
  readonly shape: Shape;
}

export interface MoveShapePayload {
  readonly id: string;
  readonly dx: number;
  readonly dy: number;
}

export interface ResizeShapePayload {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  /** New top-left corner, so a resize from the top or left edge is one action (app version 2). */
  readonly x?: number;
  readonly y?: number;
}

export interface LabelShapePayload {
  readonly id: string;
  readonly label: string;
}

/** Changes any of the fill (`color`) and style fields of a shape. */
export interface StyleShapePayload extends ShapeStyle {
  readonly id: string;
  readonly color?: string;
}

export interface DeleteShapePayload {
  readonly id: string;
}

export interface RestoreShapePayload {
  readonly id: string;
}

export interface ClaimElementPayload {
  readonly id: string;
}

export interface ReleaseElementPayload {
  readonly id: string;
}

export interface RestoreBoardPayload {
  readonly targetSeq: number;
  readonly snapshotState: WhiteboardState;
}

export type WhiteboardAction =
  | { readonly type: "create_shape"; readonly payload: CreateShapePayload }
  | { readonly type: "move_shape"; readonly payload: MoveShapePayload }
  | { readonly type: "resize_shape"; readonly payload: ResizeShapePayload }
  | { readonly type: "label_shape"; readonly payload: LabelShapePayload }
  | { readonly type: "style_shape"; readonly payload: StyleShapePayload }
  | { readonly type: "delete_shape"; readonly payload: DeleteShapePayload }
  | { readonly type: "restore_shape"; readonly payload: RestoreShapePayload }
  | { readonly type: "claim_element"; readonly payload: ClaimElementPayload }
  | { readonly type: "release_element"; readonly payload: ReleaseElementPayload }
  | { readonly type: "restore_board"; readonly payload: RestoreBoardPayload };
