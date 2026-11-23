import { err, ok } from '@game2/contracts';
import type { Result, Vec3 } from '@game2/contracts';
import { z } from 'zod';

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

/** Where the menu camera circles and what it looks at. Read from `config/menu-camera.json`. */
export interface MenuOrbit {
  /** Metres from the island centre to the point the camera circles around (and looks at). */
  readonly center: { readonly x: number; readonly z: number };
  /** Orbit radius as a share of the island's half-width. */
  readonly radiusShare: number;
  /** Camera height above the ground at the island centre, in metres. */
  readonly heightMeters: number;
  /** Height of the look-at point above the ground at the island centre, in metres. */
  readonly lookAtHeightMeters: number;
  /** Seconds for one lap. */
  readonly lapSeconds: number;
}

/** The values in the shipped config, used when none is given. */
export const DEFAULT_MENU_ORBIT: MenuOrbit = { center: { x: 0, z: 0 }, radiusShare: 0.6, heightMeters: 80, lookAtHeightMeters: 0, lapSeconds: 120 };

const configSchema = z.strictObject({
  formatVersion: z.literal(1),
  orbit: z.strictObject({
    center: z.strictObject({ x: z.number().min(-2000).max(2000), z: z.number().min(-2000).max(2000) }),
    radiusShare: z.number().min(0).max(3),
    heightMeters: z.number().min(1).max(1000),
    lookAtHeightMeters: z.number().min(-200).max(1000),
    lapSeconds: z.number().positive().max(3600),
  }),
});

/** Reads `config/menu-camera.json`. Unknown keys, missing keys and out-of-range numbers are reported, not ignored. */
export function parseMenuCameraConfig(raw: unknown): Result<MenuOrbit, readonly string[]> {
  const parsed = configSchema.safeParse(raw);
  if (!parsed.success) {
    return err(parsed.error.issues.map((issue) => `${issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)'}: ${issue.message}`));
  }
  return ok(parsed.data.orbit);
}

/** Most frames drawn per second. */
export const MENU_MAX_FPS = 30;

/** Frame timestamps jitter a little; a frame this many ms early still counts as due. */
const FRAME_SLACK_MS = 1;

/** The camera position and look-at target at `elapsedSeconds`. A function of time, the island and the orbit only. */
export function orbitPose(elapsedSeconds: number, bounds: MenuBounds, reducedMotion: boolean, orbit: MenuOrbit = DEFAULT_MENU_ORBIT): MenuPose {
  const centerX = (bounds.minX + bounds.maxX) / 2 + orbit.center.x;
  const centerZ = (bounds.minZ + bounds.maxZ) / 2 + orbit.center.z;
  const halfWidth = Math.min(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2;
  const radius = halfWidth * orbit.radiusShare;
  const angle = reducedMotion ? 0 : (elapsedSeconds / orbit.lapSeconds) * Math.PI * 2;
  return {
    position: {
      x: centerX + Math.cos(angle) * radius,
      y: bounds.centerGroundY + orbit.heightMeters,
      z: centerZ + Math.sin(angle) * radius,
    },
    target: { x: centerX, y: bounds.centerGroundY + orbit.lookAtHeightMeters, z: centerZ },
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
  /** Where the camera circles. Default: `DEFAULT_MENU_ORBIT`. */
  readonly orbit?: MenuOrbit;
  readonly reducedMotion: boolean;
  /** Called once, after the first frame has been drawn. */
  onFirstFrame(): void;
  /** Called when `render` throws. The loop has stopped by then. */
  onError?(error: unknown): void;
}

export function createMenuCamera(deps: MenuCameraDeps): MenuCamera {
  const minFrameMs = 1000 / MENU_MAX_FPS - FRAME_SLACK_MS;
  const orbit = deps.orbit ?? DEFAULT_MENU_ORBIT;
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
        deps.render(orbitPose((at - startedAt) / 1000, deps.bounds, deps.reducedMotion, orbit));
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