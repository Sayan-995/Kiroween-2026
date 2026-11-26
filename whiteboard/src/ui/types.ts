import type { AnchorSide, Shape, StrokeStyle } from "../domain/types.js";
import { createShapeSchema } from "../domain/schemas.js";

export type ToolMode = "select" | "hand" | "pen" | "eraser" | "rectangle" | "ellipse" | "connector" | "text";

export interface PanZoom {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface ConnectingState {
  readonly fromShapeId: string;
  /** The side pressed to start, or undefined to face wherever the connector ends. */
  readonly fromAnchor?: AnchorSide | undefined;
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

export type BoardRole = "host" | "editor" | "observer";

export interface CanvasKeys {
  readonly hostKey: string;
  readonly editorKey: string;
  readonly viewerKey: string;
}

/** Fresh secret keys for a new canvas; the prefix tells the browser which role a key grants. */
export function newCanvasKeys(): CanvasKeys {
  const uuid = () => globalThis.crypto.randomUUID();
  return { hostKey: `h_${uuid()}`, editorKey: `e_${uuid()}`, viewerKey: `v_${uuid()}` };
}

/** Role a key grants, read from its prefix. Display only: the server checks the whole key. */
export function roleFromKey(key: string): BoardRole | undefined {
  if (key.startsWith("h_")) return "host";
  if (key.startsWith("e_")) return "editor";
  if (key.startsWith("v_")) return "observer";
  return undefined;
}

export function inviteLink(base: string, roomId: string, key: string): string {
  const url = new URL(base);
  url.search = new URLSearchParams({ room: roomId, invite: key }).toString();
  return url.toString();
}

/** Minimum gap between cursor or drag-preview sends: about 8 per second stays under the room's 10/s ephemeral refill. */
export const EPHEMERAL_SEND_GAP_MS = 120;

export function passesThrottle(lastSentAt: number, now: number, gapMs = EPHEMERAL_SEND_GAP_MS): boolean {
  return now - lastSentAt >= gapMs;
}

/**
 * What a press or release does while a connector is being drawn from `fromId`: a different, non-connector shape
 * completes it; a press anywhere else ends it; a release ends it only after the pointer moved (drag-and-drop), so
 * press-and-release on an anchor keeps click-to-connect mode.
 */
export function connectorStep(
  fromId: string,
  target: { readonly id: string; readonly kind: string } | undefined,
  isRelease: boolean,
  movedPx: number,
): "connect" | "cancel" | "keep" {
  if (target && target.id !== fromId && target.kind !== "connector") return "connect";
  if (!isRelease) return "cancel";
  return movedPx > 4 ? "cancel" : "keep";
}

/** Smallest width or height a resize may produce. */
export const MIN_SHAPE_SIZE = 20;

/** Selection handle: a compass direction naming the corner or edge being dragged. */
export type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const RESIZE_HANDLES: readonly ResizeHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Box after dragging `handle` by (dx, dy): the opposite side or corner stays put, sizes stop at MIN_SHAPE_SIZE
 * instead of flipping, and values are whole numbers. `keepRatio` (Shift) keeps proportions when dragging a corner.
 */
export function resizeBox(initial: Box, handle: ResizeHandle, dx: number, dy: number, keepRatio = false): Box {
  const right = initial.x + initial.width;
  const bottom = initial.y + initial.height;
  let width = initial.width;
  let height = initial.height;
  if (handle.includes("e")) width = initial.width + dx;
  if (handle.includes("w")) width = initial.width - dx;
  if (handle.includes("s")) height = initial.height + dy;
  if (handle.includes("n")) height = initial.height - dy;
  if (keepRatio && handle.length === 2) {
    const scale = Math.max(width / initial.width, height / initial.height);
    width = initial.width * scale;
    height = initial.height * scale;
  }
  width = Math.max(MIN_SHAPE_SIZE, Math.round(width));
  height = Math.max(MIN_SHAPE_SIZE, Math.round(height));
  return {
    x: handle.includes("w") ? right - width : initial.x,
    y: handle.includes("n") ? bottom - height : initial.y,
    width,
    height,
  };
}

/** Style the next shape is drawn with, and what the properties panel edits. `color` is the fill. */
export interface DrawStyle {
  readonly color: string;
  readonly strokeColor: string;
  readonly strokeWidth: number;
  readonly strokeStyle: StrokeStyle;
  readonly opacity: number;
}

export const DEFAULT_STYLE: DrawStyle = {
  color: "transparent",
  strokeColor: "#1e1e1e",
  strokeWidth: 2,
  strokeStyle: "solid",
  opacity: 100,
};

export const STROKE_COLORS = ["#1e1e1e", "#e03131", "#2f9e44", "#1971c2", "#f08c00"] as const;
export const BACKGROUND_COLORS = ["transparent", "#ffc9c9", "#b2f2bb", "#a5d8ff", "#ffec99"] as const;
export const STROKE_WIDTHS = [1, 2, 4] as const;

/** Style of an existing shape, filling fields older shapes lack with how they render. */
export function styleOf(shape: Shape): DrawStyle {
  return {
    color: shape.color,
    strokeColor: shape.strokeColor ?? (shape.kind === "connector" ? shape.color : "#334155"),
    strokeWidth: shape.strokeWidth ?? 2,
    strokeStyle: shape.strokeStyle ?? "solid",
    opacity: shape.opacity ?? 100,
  };
}

export function dashArray(style: StrokeStyle, width: number): string | undefined {
  if (style === "dashed") return `${width * 4} ${width * 3}`;
  if (style === "dotted") return `${width} ${width * 2.5}`;
  return undefined;
}

/** A press that moved less than this many pixels is a click, not a drag. */
export const CLICK_SLOP_PX = 3;

export function isClick(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
  return Math.hypot(b.x - a.x, b.y - a.y) < CLICK_SLOP_PX;
}

/** Box drawn from the press point to the pointer, in any direction; `square` (Shift) makes equal sides. */
export function dragBox(start: { x: number; y: number }, end: { x: number; y: number }, square = false): Box {
  let dx = end.x - start.x;
  let dy = end.y - start.y;
  if (square) {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * side;
    dy = Math.sign(dy || 1) * side;
  }
  return {
    x: Math.round(Math.min(start.x, start.x + dx)),
    y: Math.round(Math.min(start.y, start.y + dy)),
    width: Math.max(1, Math.round(Math.abs(dx))),
    height: Math.max(1, Math.round(Math.abs(dy))),
  };
}

const inside = (outer: Box, s: Box): boolean =>
  s.x >= outer.x && s.y >= outer.y && s.x + s.width <= outer.x + outer.width && s.y + s.height <= outer.y + outer.height;

/** Shapes a selection box picks: those fully inside it, plus connectors whose two ends are both picked. */
export function shapesInBox(shapes: Readonly<Record<string, Shape>>, box: Box): string[] {
  const picked = Object.values(shapes).filter((s) => s.kind !== "connector" && inside(box, s)).map((s) => s.id);
  const set = new Set(picked);
  for (const s of Object.values(shapes)) {
    if (s.kind === "connector" && set.has(s.fromShapeId) && set.has(s.toShapeId)) picked.push(s.id);
  }
  return picked;
}

/**
 * Copies of `shapes` moved by `offset`, with fresh IDs. A connector is copied only when both its ends are copied too,
 * and then points at the copies.
 */
export function copyShapes(
  shapes: readonly Shape[],
  offset: { x: number; y: number },
  newId: (kind: string) => string,
): Shape[] {
  const ids = new Map<string, string>();
  const out: Shape[] = [];
  for (const s of shapes) {
    if (s.kind === "connector") continue;
    const id = newId(s.kind);
    ids.set(s.id, id);
    out.push({ ...s, id, x: s.x + offset.x, y: s.y + offset.y });
  }
  for (const s of shapes) {
    if (s.kind !== "connector") continue;
    const from = ids.get(s.fromShapeId);
    const to = ids.get(s.toShapeId);
    if (from && to) out.push({ ...s, id: newId(s.kind), fromShapeId: from, toShapeId: to, x: s.x + offset.x, y: s.y + offset.y });
  }
  return out;
}

/** Marker for whiteboard shapes on the system clipboard, so pasting works across tabs. */
export const CLIPBOARD_TYPE = "syncengine-whiteboard/shapes";

export function toClipboard(shapes: readonly Shape[]): string {
  return JSON.stringify({ type: CLIPBOARD_TYPE, shapes });
}

/** Shapes from clipboard text written by toClipboard; invalid entries are dropped. Undefined for any other text. */
export function fromClipboard(text: string): Shape[] | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof data !== "object" || data === null || (data as { type?: unknown }).type !== CLIPBOARD_TYPE) return undefined;
  const shapes = (data as { shapes?: unknown }).shapes;
  if (!Array.isArray(shapes)) return undefined;
  return shapes.filter((shape): shape is Shape => createShapeSchema.safeParse({ shape }).success);
}

/** Stable colour for a person's cursor and avatar. */
export function colorFor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return PALETTE[Math.abs(h) % 6]!;
}

/** True while focus is in a field that takes typed text, where single-key shortcuts must not fire. */
export function isTypingInField(): boolean {
  // Typed structurally: this module is also checked without DOM types (tsconfig.test.json).
  const el = (globalThis as { document?: { activeElement?: { tagName?: string; type?: string } | null } }).document
    ?.activeElement;
  if (el?.tagName === "TEXTAREA") return true;
  return el?.tagName === "INPUT" && !["range", "checkbox", "radio", "button", "color"].includes(el.type ?? "");
}

export const ANCHOR_SIDES: readonly AnchorSide[] = ["top", "right", "bottom", "left"];

/** Midpoint of one side of a box: where a connector attaches. */
export function anchorPoint(box: Box, side: AnchorSide): { x: number; y: number } {
  switch (side) {
    case "top":
      return { x: box.x + box.width / 2, y: box.y };
    case "right":
      return { x: box.x + box.width, y: box.y + box.height / 2 };
    case "bottom":
      return { x: box.x + box.width / 2, y: box.y + box.height };
    case "left":
      return { x: box.x, y: box.y + box.height / 2 };
  }
}

/**
 * The two attachment points of a connector. A named side is kept; an open end takes whichever side gives the shortest
 * line, so it keeps facing the other shape as shapes move.
 */
export function connectorEnds(
  from: Box,
  to: Box,
  fromSide?: AnchorSide,
  toSide?: AnchorSide,
): { from: { x: number; y: number }; to: { x: number; y: number } } {
  let best = { from: anchorPoint(from, fromSide ?? "right"), to: anchorPoint(to, toSide ?? "left"), d: Infinity };
  for (const fs of fromSide ? [fromSide] : ANCHOR_SIDES) {
    for (const ts of toSide ? [toSide] : ANCHOR_SIDES) {
      const a = anchorPoint(from, fs);
      const b = anchorPoint(to, ts);
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d < best.d) best = { from: a, to: b, d };
    }
  }
  return { from: best.from, to: best.to };
}

/**
 * Distance squared from point (px, py) to line segment (x1, y1)-(x2, y2).
 */
export function distToSegmentSquared(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return (px - x1) ** 2 + (py - y1) ** 2;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

/**
 * Checks whether an eraser point (with radius) intersects a whiteboard shape.
 */
export function hitTestShape(
  shape: Shape,
  pos: { readonly x: number; readonly y: number },
  hitRadius = 12,
  allShapes: Readonly<Record<string, Shape>> = {},
): boolean {
  const { x, y } = pos;
  const r = hitRadius;

  // 1. Connector line
  if (shape.kind === "connector") {
    const fromShape = allShapes[shape.fromShapeId];
    const toShape = allShapes[shape.toShapeId];
    if (!fromShape || !toShape) return false;
    const ends = connectorEnds(fromShape, toShape, shape.fromAnchor, shape.toAnchor);
    const d2 = distToSegmentSquared(x, y, ends.from.x, ends.from.y, ends.to.x, ends.to.y);
    return d2 <= (r + 4) ** 2;
  }

  // 2. Quick bounding box check for all geometric shapes
  const minX = shape.x - r;
  const maxX = shape.x + shape.width + r;
  const minY = shape.y - r;
  const maxY = shape.y + shape.height + r;
  if (x < minX || x > maxX || y < minY || y > maxY) {
    return false;
  }

  // 3. Freehand sketchpen stroke
  if (shape.kind === "freedraw") {
    if (!shape.points || shape.points.length === 0) return true;
    const threshold2 = (r + (shape.strokeWidth ?? 2) / 2) ** 2;
    for (let i = 0; i < shape.points.length; i++) {
      const p1 = shape.points[i]!;
      const sx1 = shape.x + p1.x;
      const sy1 = shape.y + p1.y;
      if (i === 0) {
        const d2 = (x - sx1) ** 2 + (y - sy1) ** 2;
        if (d2 <= threshold2) return true;
      } else {
        const p0 = shape.points[i - 1]!;
        const sx0 = shape.x + p0.x;
        const sy0 = shape.y + p0.y;
        if (distToSegmentSquared(x, y, sx0, sy0, sx1, sy1) <= threshold2) {
          return true;
        }
      }
    }
    return false;
  }

  // 4. Ellipse
  if (shape.kind === "ellipse") {
    const cx = shape.x + shape.width / 2;
    const cy = shape.y + shape.height / 2;
    const rx = shape.width / 2 + r;
    const ry = shape.height / 2 + r;
    if (rx <= 0 || ry <= 0) return false;
    const norm = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
    return norm <= 1;
  }

  // 5. Rectangle, sticky note, text
  return true;
}
