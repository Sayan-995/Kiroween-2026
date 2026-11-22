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
