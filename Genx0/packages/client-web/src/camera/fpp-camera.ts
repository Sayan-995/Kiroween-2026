import type { Vec3 } from '@game2/contracts';
import type { PerspectiveCamera } from 'three';
import type { ClientOptions } from '../client-options.js';

export interface FppCameraHooks {
  /** Called when pointer lock is gained or lost. */
  readonly onLockChange: (locked: boolean) => void;
  /** Called when the browser refuses pointer lock. */
  readonly onLockError: () => void;
}

export interface FppCamera {
  /** Heading in radians. The same yaw goes into every Input_Frame. Yaw 0 looks along -Z. */
  readonly yaw: number;
  /** Looking angle in radians. Positive looks up. */
  readonly pitch: number;
  readonly locked: boolean;
  attach(): void;
  dispose(): void;
  /** Adds an upward kick that fades out. Only the drawn view moves, not the aim used by the simulation. */
  kick(pitchRad: number): void;
  /** Turns the view to yaw (radians) at once. */
  setYaw(yaw: number): void;
  /** Tilts the view to pitch (radians, positive looks up) at once. */
  setPitch(pitch: number): void;
  /** While frozen the mouse does not turn the view (a menu uses the mouse). */
  setLookFrozen(frozen: boolean): void;
  /** While the pitch is frozen the mouse still turns the view left and right, and its up and down is only counted. */
  setPitchFrozen(frozen: boolean): void;
  /** Mouse movement in pixels since the last call that did not turn the view (frozen look or frozen pitch, pointer locked). */
  takeFrozenMovement(): { readonly x: number; readonly y: number };
  /** Multiplies the mouse sensitivity, so a zoomed view turns at the same on-screen speed. */
  setLookScale(scale: number): void;
  /** Puts the camera at the eyes of a character standing at `feet`. */
  update(camera: PerspectiveCamera, feet: Vec3, deltaSeconds: number): void;
  /**
   * Turns the view by the arrow keys held, for `deltaSeconds`. Call once per frame, in every view (first person or
   * from behind), before the input is sampled. Works with or without the pointer locked; not while the look is frozen.
   */
  steer(deltaSeconds: number): void;
}

const DEG_TO_RAD = Math.PI / 180;
/** How fast the kick fades, per second. */
const KICK_DECAY = 9;
/** Arrow keys turn the view this fast (radians per second): left and right about 130°/s, up and down about 80°/s. */
const ARROW_YAW_RATE = 2.3;
const ARROW_PITCH_RATE = 1.4;
const ARROW_CODES: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

function isEditable(target: EventTarget | null): boolean {
  const element = target as { tagName?: string; isContentEditable?: boolean } | null;
  const tag = element?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element?.isContentEditable === true;
}

export function createFppCamera(canvas: HTMLCanvasElement, doc: Document, options: ClientOptions, hooks: FppCameraHooks): FppCamera {
  const pitchLimit = options.pitchLimitDeg * DEG_TO_RAD;
  let yaw = 0;
  let pitch = 0;
  let punch = 0;
  let lookScale = 1;
  let lookFrozen = false;
  let pitchFrozen = false;
  let frozenX = 0;
  let frozenY = 0;
  let attached = false;

  const isLocked = (): boolean => doc.pointerLockElement === canvas;

  const onMouseMove = (event: MouseEvent): void => {
    if (!isLocked()) return;
    if (lookFrozen) {
      frozenX += event.movementX;
      frozenY += event.movementY;
      return;
    }
    const sensitivity = options.lookSensitivity * lookScale;
    // Moving the mouse right turns the view right, which is a negative yaw (forward is -Z at yaw 0).
    yaw -= event.movementX * sensitivity;
    if (pitchFrozen) {
      frozenY += event.movementY;
      return;
    }
    // Moving the mouse down looks down.
    pitch = Math.min(pitchLimit, Math.max(-pitchLimit, pitch - event.movementY * sensitivity));
  };
  const onClick = (): void => {
    if (isLocked()) return;
    try {
      void Promise.resolve(canvas.requestPointerLock()).catch(() => hooks.onLockError());
    } catch {
      hooks.onLockError();
    }
  };
  const onLockChange = (): void => hooks.onLockChange(isLocked());
  const onLockError = (): void => hooks.onLockError();

  /** Arrow keys held now. Only while the game itself has the keyboard: not in a text field or on a focused button or slider. */
  const arrows = new Set<string>();
  const gameHasKeys = (target: EventTarget | null): boolean => {
    if (isEditable(target)) return false;
    const active = doc.activeElement;
    return isLocked() || active === null || active === doc.body || active === canvas;
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!ARROW_CODES.includes(event.code) || !gameHasKeys(event.target)) return;
    // The page must not scroll.
    event.preventDefault();
    arrows.add(event.code);
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    arrows.delete(event.code);
  };
  const clearArrows = (): void => arrows.clear();
  const win = doc.defaultView;

  return {
    get yaw(): number {
      return yaw;
    },
    get pitch(): number {
      return pitch;
    },
    get locked(): boolean {
      return isLocked();
    },
    attach(): void {
      if (attached) return;
      attached = true;
      doc.addEventListener('mousemove', onMouseMove);
      doc.addEventListener('pointerlockchange', onLockChange);
      doc.addEventListener('pointerlockerror', onLockError);
      canvas.addEventListener('click', onClick);
      win?.addEventListener('keydown', onKeyDown);
      win?.addEventListener('keyup', onKeyUp);
      win?.addEventListener('blur', clearArrows);
    },
    dispose(): void {
      if (!attached) return;
      attached = false;
      doc.removeEventListener('mousemove', onMouseMove);
      doc.removeEventListener('pointerlockchange', onLockChange);
      doc.removeEventListener('pointerlockerror', onLockError);
      canvas.removeEventListener('click', onClick);
      win?.removeEventListener('keydown', onKeyDown);
      win?.removeEventListener('keyup', onKeyUp);
      win?.removeEventListener('blur', clearArrows);
      clearArrows();
    },
    steer(deltaSeconds): void {
      if (lookFrozen || arrows.size === 0 || !(deltaSeconds > 0)) return;
      // Capped, so a long frame (a hitch while loading) does not spin the view.
      const seconds = Math.min(deltaSeconds, 0.1);
      const turn = (arrows.has('ArrowLeft') ? 1 : 0) - (arrows.has('ArrowRight') ? 1 : 0);
      const tilt = (arrows.has('ArrowUp') ? 1 : 0) - (arrows.has('ArrowDown') ? 1 : 0);
      // Left turns left (yaw grows, as with the mouse moving left); up looks up. A zoomed view turns slower, like the mouse.
      yaw += turn * ARROW_YAW_RATE * lookScale * seconds;
      // With the pitch frozen, Up and Down count as the mouse's up and down would (pixels of the same turn).
      if (pitchFrozen) frozenY -= (tilt * ARROW_PITCH_RATE * seconds) / options.lookSensitivity;
      if (pitchFrozen) return;
      pitch = Math.min(pitchLimit, Math.max(-pitchLimit, pitch + tilt * ARROW_PITCH_RATE * lookScale * seconds));
    },
    kick(pitchRad: number): void {
      punch += pitchRad;
    },
    setLookFrozen(frozen: boolean): void {
      lookFrozen = frozen;
    },
    setPitchFrozen(frozen: boolean): void {
      pitchFrozen = frozen;
    },
    takeFrozenMovement() {
      const taken = { x: frozenX, y: frozenY };
      frozenX = 0;
      frozenY = 0;
      return taken;
    },
    setLookScale(scale: number): void {
      lookScale = scale;
    },
    setYaw(next: number): void {
      yaw = next;
    },
    setPitch(next: number): void {
      pitch = Math.min(pitchLimit, Math.max(-pitchLimit, next));
    },
    update(camera, feet, deltaSeconds): void {
      punch *= Math.exp(-KICK_DECAY * deltaSeconds);
      camera.position.set(feet.x, feet.y + options.eyeHeight, feet.z);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(Math.min(pitchLimit, pitch + punch), yaw, 0);
    },
  };
}
