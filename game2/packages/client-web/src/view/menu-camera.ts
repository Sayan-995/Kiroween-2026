import type { Vec3 } from '@game2/contracts';

/** The island's extent on the ground plane and the highest ground at its centre, in metres. */
export interface MenuBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  /** Height of the highest ground at the island centre. */
  readonly centerGroundY: number;
}

export interface MenuPose {
  readonly position: Vec3;
  readonly target: Vec3;
}

/** Orbit radius as a share of the island's half-width. */
export const ORBIT_RADIUS_SHARE = 0.6;
/** Camera height above the highest ground at the centre, in metres. */
export const ORBIT_HEIGHT_METERS = 80;
/** Seconds for one lap. */
export const ORBIT_LAP_SECONDS = 120;
/** Most frames drawn per second. */
export const MENU_MAX_FPS = 30;

/** Frame timestamps jitter a little; a frame this many ms early still counts as due. */
const FRAME_SLACK_MS = 1;

/** The camera position and look-at target at `elapsedSeconds`. A function of time only. */
export function orbitPose(elapsedSeconds: number, bounds: MenuBounds, reducedMotion: boolean): MenuPose {
  const centerX = (bounds.minX + bounds.maxX) / 2;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2;
  const halfWidth = Math.min(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2;
  const radius = halfWidth * ORBIT_RADIUS_SHARE;
  const angle = reducedMotion ? 0 : (elapsedSeconds / ORBIT_LAP_SECONDS) * Math.PI * 2;
  return {
    position: {
      x: centerX + Math.cos(angle) * radius,
      y: bounds.centerGroundY + ORBIT_HEIGHT_METERS,
      z: centerZ + Math.sin(angle) * radius,
    },
    target: { x: centerX, y: bounds.centerGroundY, z: centerZ },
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
        deps.render(orbitPose((at - startedAt) / 1000, deps.bounds, deps.reducedMotion));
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
