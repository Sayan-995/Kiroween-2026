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

/** What to do once a drag's claim settles: start dragging, give the claim back, or nothing. */
export function claimOutcome(granted: boolean, released: boolean): "drag" | "release" | "none" {
  return !granted ? "none" : released ? "release" : "drag";
}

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
