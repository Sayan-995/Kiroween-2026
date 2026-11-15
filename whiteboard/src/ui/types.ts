import type { Shape } from "../domain/types.js";

export type ToolMode = "select" | "rectangle" | "ellipse" | "sticky_note" | "connector";

export interface PanZoom {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface ConnectingState {
  readonly fromShapeId: string;
  readonly currentPos: { readonly x: number; readonly y: number };
}

export interface DraggingState {
  readonly shapeId: string;
  readonly startPointer: { readonly x: number; readonly y: number };
  readonly initialShapePos: { readonly x: number; readonly y: number };
  readonly currentShapePos: { readonly x: number; readonly y: number };
}

export const PALETTE = [
  "#3b82f6", // Blue
  "#10b981", // Green
  "#f59e0b", // Amber
  "#ef4444", // Red
  "#8b5cf6", // Purple
  "#64748b", // Slate
  "#fef08a", // Sticky Yellow
  "#fbcfe8", // Sticky Pink
] as const;
