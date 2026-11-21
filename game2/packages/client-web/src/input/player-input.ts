import type { InputFrame, InputSource } from '@game2/contracts';

export interface PlayerInput extends InputSource {
  attach(): void;
  dispose(): void;
}

const WATCHED_CODES: readonly string[] = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyR', 'KeyT'];
const LEFT_BUTTON = 0;
const RIGHT_BUTTON = 2;

function isEditable(target: EventTarget | null): boolean {
  const element = target as { tagName?: string; isContentEditable?: boolean } | null;
  const tag = element?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element?.isContentEditable === true;
}

/**
 * Keyboard and mouse adapter for the Input_Source port. W, A, S, D, Space, Shift, R by `KeyboardEvent.code`,
 * left mouse button to fire and right mouse button (held) to aim, only while the pointer is locked to the canvas.
 * Space, R and fire presses are latched until the next sample, so a quick tap between two steps is not lost.
 */
export function createPlayerInput(win: Window, doc: Document, canvas: HTMLCanvasElement): PlayerInput {
  const held = new Set<string>();
  let jumpPending = false;
  let reloadPending = false;
  let transformPending = false;
  let firePending = false;
  let fireHeld = false;
  let aimHeld = false;
  let attached = false;

  const clear = (): void => {
    held.clear();
    jumpPending = false;
    reloadPending = false;
    transformPending = false;
    firePending = false;
    fireHeld = false;
    aimHeld = false;
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!WATCHED_CODES.includes(event.code) || isEditable(event.target)) return;
    event.preventDefault();
    if (event.repeat || held.has(event.code)) return;
    held.add(event.code);
    if (event.code === 'Space') jumpPending = true;
    if (event.code === 'KeyR') reloadPending = true;
    if (event.code === 'KeyT') transformPending = true;
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    if (!WATCHED_CODES.includes(event.code)) return;
    held.delete(event.code);
  };
  const onMouseDown = (event: MouseEvent): void => {
    if (doc.pointerLockElement !== canvas) return;
    if (event.button === LEFT_BUTTON) {
      fireHeld = true;
      firePending = true;
    } else if (event.button === RIGHT_BUTTON) {
      aimHeld = true;
    }
  };
  const onMouseUp = (event: MouseEvent): void => {
    if (event.button === LEFT_BUTTON) fireHeld = false;
    else if (event.button === RIGHT_BUTTON) aimHeld = false;
  };
  // Right click would open the browser menu over the game.
  const onContextMenu = (event: Event): void => {
    event.preventDefault();
  };
  const onLockChange = (): void => {
    if (doc.pointerLockElement === canvas) return;
    fireHeld = false;
    aimHeld = false;
  };
  const onVisibility = (): void => {
    if (doc.hidden) clear();
  };

  return {
    attach(): void {
      if (attached) return;
      attached = true;
      win.addEventListener('keydown', onKeyDown);
      win.addEventListener('keyup', onKeyUp);
      win.addEventListener('blur', clear);
      doc.addEventListener('mousedown', onMouseDown);
      doc.addEventListener('mouseup', onMouseUp);
      canvas.addEventListener('contextmenu', onContextMenu);
      doc.addEventListener('pointerlockchange', onLockChange);
      doc.addEventListener('visibilitychange', onVisibility);
    },
    dispose(): void {
      if (!attached) return;
      attached = false;
      win.removeEventListener('keydown', onKeyDown);
      win.removeEventListener('keyup', onKeyUp);
      win.removeEventListener('blur', clear);
      doc.removeEventListener('mousedown', onMouseDown);
      doc.removeEventListener('mouseup', onMouseUp);
      canvas.removeEventListener('contextmenu', onContextMenu);
      doc.removeEventListener('pointerlockchange', onLockChange);
      doc.removeEventListener('visibilitychange', onVisibility);
      clear();
    },
    sample(yaw: number, pitch = 0): InputFrame {
      const moveX = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
      const moveZ = (held.has('KeyW') ? 1 : 0) - (held.has('KeyS') ? 1 : 0);
      const frame: InputFrame = {
        moveX: moveX as -1 | 0 | 1,
        moveZ: moveZ as -1 | 0 | 1,
        jump: jumpPending,
        jumpHeld: held.has('Space'),
        yaw,
        sprint: held.has('ShiftLeft') || held.has('ShiftRight'),
        aim: aimHeld,
        fire: fireHeld || firePending,
        reload: reloadPending,
        pitch,
        transform: transformPending,
      };
      jumpPending = false;
      reloadPending = false;
      transformPending = false;
      firePending = false;
      return frame;
    },
  };
}
