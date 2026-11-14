import type { InputFrame, InputSource } from '@game2/contracts';

export interface PlayerInput extends InputSource {
  attach(): void;
  dispose(): void;
}

const WATCHED_CODES: readonly string[] = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyR'];

function isEditable(target: EventTarget | null): boolean {
  const element = target as { tagName?: string; isContentEditable?: boolean } | null;
  const tag = element?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || element?.isContentEditable === true;
}

/**
 * Keyboard and mouse adapter for the Input_Source port. W, A, S, D, Space, Shift, R by `KeyboardEvent.code`,
 * left mouse button to fire (only while the pointer is locked to the canvas).
 * Space, R and mouse presses are latched until the next sample, so a quick tap between two steps is not lost.
 */
export function createPlayerInput(win: Window, doc: Document, canvas: HTMLCanvasElement): PlayerInput {
  const held = new Set<string>();
  let jumpPending = false;
  let reloadPending = false;
  let firePending = false;
  let fireHeld = false;
  let attached = false;

  const clear = (): void => {
    held.clear();
    jumpPending = false;
    reloadPending = false;
    firePending = false;
    fireHeld = false;
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!WATCHED_CODES.includes(event.code) || isEditable(event.target)) return;
    event.preventDefault();
    if (event.repeat || held.has(event.code)) return;
    held.add(event.code);
    if (event.code === 'Space') jumpPending = true;
    if (event.code === 'KeyR') reloadPending = true;
  };
  const onKeyUp = (event: KeyboardEvent): void => {
    if (!WATCHED_CODES.includes(event.code)) return;
    held.delete(event.code);
  };
  const onMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0 || doc.pointerLockElement !== canvas) return;
    fireHeld = true;
    firePending = true;
  };
  const onMouseUp = (event: MouseEvent): void => {
    if (event.button === 0) fireHeld = false;
  };
  const onLockChange = (): void => {
    if (doc.pointerLockElement !== canvas) fireHeld = false;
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
      doc.removeEventListener('pointerlockchange', onLockChange);
      doc.removeEventListener('visibilitychange', onVisibility);
      clear();
    },
    sample(yaw: number): InputFrame {
      const moveX = (held.has('KeyD') ? 1 : 0) - (held.has('KeyA') ? 1 : 0);
      const moveZ = (held.has('KeyW') ? 1 : 0) - (held.has('KeyS') ? 1 : 0);
      const frame: InputFrame = {
        moveX: moveX as -1 | 0 | 1,
        moveZ: moveZ as -1 | 0 | 1,
        jump: jumpPending,
        yaw,
        sprint: held.has('ShiftLeft') || held.has('ShiftRight'),
        fire: fireHeld || firePending,
        reload: reloadPending,
      };
      jumpPending = false;
      reloadPending = false;
      firePending = false;
      return frame;
    },
  };
}
