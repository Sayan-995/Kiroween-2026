import type { Vec3 } from '@game2/contracts';

/** The island's extent on the ground plane and the highest ground at its centre, in metres. */
export interface MenuBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  /** Height of the highest ground at the island centre. */
  readonly centerGroundY: number;
  /** Height of the lowest ground the camera may see (the sea). Default: 30 m below the centre. */
  readonly floorY?: number;
}

export interface MenuPose {
  readonly position: Vec3;
  readonly target: Vec3;
}

/** The camera's vertical field of view and its width over height. The orbit needs both to keep the island's edge out of the picture. */
export interface MenuView {
  readonly vFovDeg: number;
  readonly aspect: number;
}

/** The view used when none is given. */
export const DEFAULT_MENU_VIEW: MenuView = { vFovDeg: 75, aspect: 16 / 9 };
/** Orbit radius as a share of the island's half-width. */
export const ORBIT_RADIUS_SHARE = 0.25;
/** The highest the camera flies above the highest ground at the centre, in metres. It comes lower when the edge would show. */
export const ORBIT_HEIGHT_METERS = 70;
/** The lowest it comes, in metres above the highest ground at the centre. */
export const MIN_ORBIT_HEIGHT_METERS = 12;
/** Seconds for one lap. */
export const ORBIT_LAP_SECONDS = 120;
/** Most frames drawn per second. */
export const MENU_MAX_FPS = 30;
/** The camera looks down at least this steeply, in degrees. It goes steeper when the edge would otherwise be in view. */
export const MIN_PITCH_DEG = 35;
/** A look steeper than this is only used when no lower flight avoids it. */
export const COMFORT_PITCH_DEG = 62;
/** The steepest look, in degrees. Straight down is 90. */
export const MAX_PITCH_DEG = 88;
/** Share of the island's half-width, counted from the edge, that the picture must stay clear of. */
export const EDGE_MARGIN_SHARE = 0.06;
/** How many headings around the island are tried while a framing is looked for, and when it is checked. */
const SEARCH_HEADINGS = 48;
const CHECK_HEADINGS = 360;
/** Rays through the picture's edge and middle that must land on the island. */
const RAY_GRID = [-1, -0.5, 0, 0.5, 1] as const;
const BISECTION_STEPS = 20;
/** Degrees added to the pitch found, for the headings between the samples. */
const PITCH_SAFETY_DEG = 1.5;
/** Metres the flight comes down between tries. */
const HEIGHT_STEP_METERS = 4;

/** Frame timestamps jitter a little; a frame this many ms early still counts as due. */
const FRAME_SLACK_MS = 1;

/** How high the orbit flies and how steeply it looks down. One value for the whole lap, so the picture does not tilt while it turns. */
export interface MenuFraming {
  /** Metres above the highest ground at the centre. */
  readonly heightMeters: number;
  /** Degrees below the horizon. */
  readonly pitchDeg: number;
}

const toRadians = (degrees: number): number => (degrees * Math.PI) / 180;

/** Height of the sea (the lowest ground a ray may land on). Rays that reach it would reach any higher ground sooner. */
function floorOf(bounds: MenuBounds): number {
  return bounds.floorY ?? bounds.centerGroundY - 30;
}

function halfWidthOf(bounds: MenuBounds): number {
  return Math.min(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2;
}

/** Where the orbit is at `angle` (radians) and the heading toward the centre. */
function orbitPoint(bounds: MenuBounds, angle: number, heightMeters: number): { x: number; y: number; z: number; heading: number } {
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2;
  const radius = halfWidthOf(bounds) * ORBIT_RADIUS_SHARE;
  const x = centerX + Math.cos(angle) * radius;
  const z = centerZ + Math.sin(angle) * radius;
  return { x, y: bounds.centerGroundY + heightMeters, z, heading: Math.atan2(centerZ - z, centerX - x) };
}

/** True when every ray through the edge and middle of the picture lands on the island, inside the margin. */
function viewStaysOnIsland(bounds: MenuBounds, view: MenuView, camera: { x: number; y: number; z: number; heading: number }, pitchRad: number): boolean {
  const margin = halfWidthOf(bounds) * EDGE_MARGIN_SHARE;
  const forwardX = Math.cos(camera.heading);
  const forwardZ = Math.sin(camera.heading);
  const tanV = Math.tan(toRadians(view.vFovDeg) / 2);
  const drop = camera.y - floorOf(bounds);
  for (const u of RAY_GRID) {
    for (const v of RAY_GRID) {
      const up = v * tanV;
      const side = u * tanV * view.aspect;
      const down = Math.sin(pitchRad) - up * Math.cos(pitchRad);
      if (down <= 1e-6) return false;
      const along = Math.cos(pitchRad) + up * Math.sin(pitchRad);
      const reach = drop / down;
      const x = camera.x + (forwardX * along - forwardZ * side) * reach;
      const z = camera.z + (forwardZ * along + forwardX * side) * reach;
      if (x < bounds.minX + margin || x > bounds.maxX - margin || z < bounds.minZ + margin || z > bounds.maxZ - margin) return false;
    }
  }
  return true;
}

function lapStaysOnIsland(bounds: MenuBounds, view: MenuView, heightMeters: number, pitchDeg: number, headings: number): boolean {
  const pitch = toRadians(pitchDeg);
  for (let i = 0; i < headings; i += 1) {
    if (!viewStaysOnIsland(bounds, view, orbitPoint(bounds, (i / headings) * Math.PI * 2, heightMeters), pitch)) return false;
  }
  return true;
}

/** The shallowest pitch at this height that keeps the lap on the island, or undefined when none does. */
function pitchAt(bounds: MenuBounds, view: MenuView, heightMeters: number): number | undefined {
  const clear = (pitchDeg: number): boolean => lapStaysOnIsland(bounds, view, heightMeters, pitchDeg, SEARCH_HEADINGS);
  let found: number;
  if (clear(MIN_PITCH_DEG)) found = MIN_PITCH_DEG;
  else if (!clear(MAX_PITCH_DEG)) return undefined;
  else {
    let shallow = MIN_PITCH_DEG;
    let steep = MAX_PITCH_DEG;
    for (let i = 0; i < BISECTION_STEPS; i += 1) {
      const middle = (shallow + steep) / 2;
      if (clear(middle)) steep = middle;
      else shallow = middle;
    }
    found = steep;
  }
  // A little steeper for the headings between the samples, checked on many more of them.
  for (const pitch of [found + PITCH_SAFETY_DEG, found + 2 * PITCH_SAFETY_DEG, found]) {
    const safe = Math.min(MAX_PITCH_DEG, pitch);
    if (lapStaysOnIsland(bounds, view, heightMeters, safe, CHECK_HEADINGS)) return safe;
  }
  return undefined;
}

/**
 * The highest flight whose lap never shows anything outside the island with a comfortable look down, coming lower in
 * steps when a wide window would show the edge. When even the lowest flight needs a steep look, that is used.
 */
export function menuFraming(bounds: MenuBounds, view: MenuView = DEFAULT_MENU_VIEW): MenuFraming {
  let fallback: MenuFraming | undefined;
  for (let height = ORBIT_HEIGHT_METERS; height >= MIN_ORBIT_HEIGHT_METERS; height -= HEIGHT_STEP_METERS) {
    const pitch = pitchAt(bounds, view, height);
    if (pitch === undefined) continue;
    if (pitch <= COMFORT_PITCH_DEG) return { heightMeters: height, pitchDeg: pitch };
    if (fallback === undefined || pitch < fallback.pitchDeg) fallback = { heightMeters: height, pitchDeg: pitch };
  }
  return fallback ?? { heightMeters: MIN_ORBIT_HEIGHT_METERS, pitchDeg: MAX_PITCH_DEG };
}

/** The camera position and look-at target at `elapsedSeconds`. A function of time, the island and the view only. */
export function orbitPose(
  elapsedSeconds: number,
  bounds: MenuBounds,
  reducedMotion: boolean,
  view: MenuView = DEFAULT_MENU_VIEW,
  framing: MenuFraming = menuFraming(bounds, view),
): MenuPose {
  const angle = reducedMotion ? 0 : (elapsedSeconds / ORBIT_LAP_SECONDS) * Math.PI * 2;
  const point = orbitPoint(bounds, angle, framing.heightMeters);
  const pitch = toRadians(framing.pitchDeg);
  const ahead = 100;
  return {
    position: { x: point.x, y: point.y, z: point.z },
    target: {
      x: point.x + Math.cos(point.heading) * Math.cos(pitch) * ahead,
      y: point.y - Math.sin(pitch) * ahead,
      z: point.z + Math.sin(point.heading) * Math.cos(pitch) * ahead,
    },
  };
}
export interface MenuCamera {
  /** Begins the frame loop. Does nothing while it already runs. */
  start(): void;
  /** Cancels the loop. Safe to call any number of times, also before `start`. */
  stop(): void;
  readonly running: boolean;
}

export interface MenuCameraDeps {
  /** Sets the camera to `pose` and draws one frame. */
  render(pose: MenuPose): void;
  raf(callback: (timestamp: number) => void): number;
  cancel(handle: number): void;
  /** Milliseconds on a monotonic clock. */
  now(): number;
  readonly bounds: MenuBounds;
  /** The camera's field of view and aspect now. Read each frame, so a resized window keeps the edge out of the picture. Default: DEFAULT_MENU_VIEW. */
  readonly view?: () => MenuView;
  readonly reducedMotion: boolean;
  /** Called once, after the first frame has been drawn. */
  onFirstFrame(): void;
  /** Called when `render` throws. The loop has stopped by then. */
  onError?(error: unknown): void;
}

export function createMenuCamera(deps: MenuCameraDeps): MenuCamera {
  const minFrameMs = 1000 / MENU_MAX_FPS - FRAME_SLACK_MS;
  let handle: number | undefined;
  let running = false;
  let startedAt = 0;
  let lastDrawAt: number | undefined;
  let announced = false;
  let framed: { readonly vFovDeg: number; readonly aspect: number; readonly framing: MenuFraming } | undefined;
  /** The framing is looked for again only when the view changes. */
  const framingOf = (view: MenuView): MenuFraming => {
    if (framed === undefined || framed.vFovDeg !== view.vFovDeg || framed.aspect !== view.aspect) {
      framed = { vFovDeg: view.vFovDeg, aspect: view.aspect, framing: menuFraming(deps.bounds, view) };
    }
    return framed.framing;
  };

  const stop = (): void => {
    running = false;
    if (handle !== undefined) {
      const pending = handle;
      handle = undefined;
      deps.cancel(pending);
    }
  };

  const frame = (): void => {
    handle = undefined;
    if (!running) return;
    const at = deps.now();
    if (lastDrawAt === undefined || at - lastDrawAt >= minFrameMs) {
      lastDrawAt = at;
      try {
        const view = deps.view?.() ?? DEFAULT_MENU_VIEW;
        deps.render(orbitPose((at - startedAt) / 1000, deps.bounds, deps.reducedMotion, view, framingOf(view)));
        if (!announced) {
          announced = true;
          deps.onFirstFrame();
        }
      } catch (error) {
        stop();
        deps.onError?.(error);
        return;
      }
      if (!running) return;
    }
    handle = deps.raf(frame);
  };

  return {
    start(): void {
      if (running) return;
      running = true;
      startedAt = deps.now();
      lastDrawAt = undefined;
      handle = deps.raf(frame);
    },
    stop,
    get running(): boolean {
      return running;
    },
  };
}
