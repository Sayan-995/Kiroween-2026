export const MIN_VISIBLE_M = 10;
export const BASE_MAX_VISIBLE_M = 80;
export const MIN_TILT_DEG = 0;
export const MAX_TILT_DEG = 25;

/** Arena input, in metres. */
export interface CameraArena {
  readonly width: number;
  readonly depth: number;
  readonly boundaryThickness: number;
}

/**
 * Immutable camera state. `visibleSize` is the visible extent in metres along the
 * view's longer axis. `centerX` and `centerZ` are the look-at point on the ground plane.
 */
export interface CameraState {
  readonly arena: CameraArena;
  readonly centerX: number;
  readonly centerZ: number;
  readonly visibleSize: number;
  readonly tiltDeg: number;
}

export interface ZoomLimits {
  readonly min: number;
  readonly max: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Longer side plus twice the boundary thickness. */
export function framingExtent(arena: CameraArena): number {
  return Math.max(arena.width, arena.depth) + 2 * arena.boundaryThickness;
}

export function zoomLimits(arena: CameraArena): ZoomLimits {
  return { min: MIN_VISIBLE_M, max: Math.max(BASE_MAX_VISIBLE_M, framingExtent(arena)) };
}

/** The look-at point stays inside the arena plus boundary, so the arena is always partly in view. */
function clampCenter(arena: CameraArena, x: number, z: number): { x: number; z: number } {
  const hx = arena.width / 2 + arena.boundaryThickness;
  const hz = arena.depth / 2 + arena.boundaryThickness;
  return { x: clamp(x, -hx, hx), z: clamp(z, -hz, hz) };
}

function sanitize(v: number, fallback: number): number {
  return Number.isFinite(v) ? v : fallback;
}

/** Initial state framing the arena plus its boundary, centred, with no tilt. */
export function frameArena(arena: CameraArena, tiltDeg = 0): CameraState {
  const limits = zoomLimits(arena);
  return {
    arena,
    centerX: 0,
    centerZ: 0,
    visibleSize: clamp(framingExtent(arena), limits.min, limits.max),
    tiltDeg: clamp(sanitize(tiltDeg, 0), MIN_TILT_DEG, MAX_TILT_DEG),
  };
}

/** Re-frame for a new arena, keeping the current tilt. */
export function reframe(state: CameraState, arena: CameraArena): CameraState {
  return frameArena(arena, state.tiltDeg);
}

/** Move the look-at point by a ground-plane delta in metres, then clamp. */
export function pan(state: CameraState, dxMeters: number, dzMeters: number): CameraState {
  const c = clampCenter(
    state.arena,
    state.centerX + sanitize(dxMeters, 0),
    state.centerZ + sanitize(dzMeters, 0),
  );
  return { ...state, centerX: c.x, centerZ: c.z };
}

/** Multiply the visible size by `factor` (above 1 zooms out), clamped to the zoom limits. */
export function zoomBy(state: CameraState, factor: number): CameraState {
  if (!Number.isFinite(factor) || factor <= 0) return state;
  return setVisibleSize(state, state.visibleSize * factor);
}

export function setVisibleSize(state: CameraState, visibleSize: number): CameraState {
  const limits = zoomLimits(state.arena);
  return { ...state, visibleSize: clamp(sanitize(visibleSize, state.visibleSize), limits.min, limits.max) };
}

export function setTilt(state: CameraState, tiltDeg: number): CameraState {
  return {
    ...state,
    tiltDeg: clamp(sanitize(tiltDeg, state.tiltDeg), MIN_TILT_DEG, MAX_TILT_DEG),
  };
}

export interface OrthoFrustum {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** Frustum for an aspect ratio (width / height); `visibleSize` spans the longer axis. */
export function frustumFor(state: CameraState, aspect: number): OrthoFrustum {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const w = a >= 1 ? state.visibleSize : state.visibleSize * a;
  const h = a >= 1 ? state.visibleSize / a : state.visibleSize;
  return { left: -w / 2, right: w / 2, top: h / 2, bottom: -h / 2 };
}

export interface CameraPose {
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly target: { readonly x: number; readonly y: number; readonly z: number };
}

/** Camera pose: tilt is measured from vertical and leans toward +Z (south), looking at the centre. */
export function poseFor(state: CameraState, distance = 200): CameraPose {
  const t = (state.tiltDeg * Math.PI) / 180;
  return {
    position: {
      x: state.centerX,
      y: distance * Math.cos(t),
      z: state.centerZ + distance * Math.sin(t),
    },
    target: { x: state.centerX, y: 0, z: state.centerZ },
  };
}
