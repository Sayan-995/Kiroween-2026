import type { FormId } from '@game2/contracts';
import type { AnimalOption } from './animal-choice.js';
import { limitToRadius, wheelSegmentAt } from './wheel-select.js';
import type { WheelPoint } from './wheel-select.js';

/** What the wheel needs from the rest of the game. */
export interface AnimalWheelDeps {
  readonly win: Window;
  readonly doc: Document;
  /** The animals to offer right now, in the order of the wheel. */
  readonly options: () => readonly AnimalOption[];
  /** True when the wheel may open: the player is the soldier and is free to change form. */
  readonly canOpen: () => boolean;
  /** Called when an animal is picked: a click on the lit one, or its number key. */
  readonly onPick: (id: FormId) => void;
  /** Called with true when the wheel opens and false when it closes: the view must not turn while it is open. */
  readonly onOpenChange: (open: boolean) => void;
  /** Shows and hides the ring. */
  readonly view: {
    show(options: readonly AnimalOption[], selected: FormId): void;
    select(id: FormId): void;
    moveCursor(point: WheelPoint): void;
    hide(): void;
  };
  /** Distance in pixels from the middle to the middle of an animal: the mouse is kept inside this circle. */
  readonly radius: number;
}

export interface AnimalWheel {
  readonly isOpen: boolean;
  /** True while the left button belongs to the wheel (it is open, or its picking click is still held): no firing. */
  readonly holdsFire: boolean;
  /**
   * True once for the T press that opened the wheel. The game calls it when the input reports a T press, and drops that press:
   * the wheel owns it, and it must not also change the form.
   */
  takeOpeningPress(): boolean;
  /** Closes the wheel without choosing. */
  cancel(): void;
  dispose(): void;
}

/** Mouse travel in pixels from the middle before a different animal is lit; inside it the lit animal stays. */
const DEAD_ZONE_PX = 28;

/** The number keys that pick an animal straight away while the ring is open (Digit1 and Numpad1, ...). */
export const ANIMAL_KEYS: Readonly<Record<string, FormId>> = Object.freeze({
  Digit1: 'eagle',
  Numpad1: 'eagle',
  Digit2: 'snake',
  Numpad2: 'snake',
  Digit3: 'kong',
  Numpad3: 'kong',
});
const LEFT_BUTTON = 0;

/**
 * The animal choice of the T key. Pressing T as the soldier opens a ring of animals with the first one lit, and the ring
 * stays open until an animal is picked. The mouse moves a dot over the ring (the view stays still) and the animal in that
 * direction lights up; a left click changes into the lit animal. 1, 2 and 3 change into the eagle, the snake and Kong
 * at once. T again, Escape, leaving the page or losing the pointer closes the ring without a change.
 */
export function createAnimalWheel(deps: AnimalWheelDeps): AnimalWheel {
  let open = false;
  let openingPress = false;
  /** True from the click that picked an animal until that button is let go, so the click never fires the rifle. */
  let pickClickHeld = false;
  let options: readonly AnimalOption[] = [];
  let selected: FormId | undefined;
  let cursor: WheelPoint = { x: 0, y: 0 };

  const close = (): void => {
    if (!open) return;
    open = false;
    deps.view.hide();
    deps.onOpenChange(false);
  };

  const pick = (id: FormId): void => {
    close();
    deps.onPick(id);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Escape' && open) {
      close();
      return;
    }
    const target = event.target as { tagName?: string } | null;
    if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
    if (open && event.code in ANIMAL_KEYS) {
      event.preventDefault();
      if (event.repeat) return;
      const id = ANIMAL_KEYS[event.code];
      if (id === undefined) return;
      // Only an animal on the ring (loaded and allowed here) can be picked; another number does nothing.
      if (options.some((option) => option.id === id)) pick(id);
      return;
    }
    if (event.code !== 'KeyT' || event.repeat) return;
    if (open) {
      // T again closes the ring. That press belongs to the wheel too: it must not change the form.
      openingPress = true;
      close();
      return;
    }
    if (!deps.canOpen()) return;
    const offered = deps.options();
    if (offered.length === 0) return;
    options = offered;
    selected = offered[0]?.id;
    if (selected === undefined) return;
    cursor = { x: 0, y: 0 };
    open = true;
    openingPress = true;
    deps.view.show(options, selected);
    deps.onOpenChange(true);
  };

  const onMouseDown = (event: MouseEvent): void => {
    if (!open || event.button !== LEFT_BUTTON) return;
    pickClickHeld = true;
    if (selected !== undefined) pick(selected);
  };
  const onMouseUp = (event: MouseEvent): void => {
    if (event.button === LEFT_BUTTON) pickClickHeld = false;
  };

  const onMouseMove = (event: MouseEvent): void => {
    if (!open) return;
    cursor = limitToRadius({ x: cursor.x + event.movementX, y: cursor.y + event.movementY }, deps.radius);
    deps.view.moveCursor(cursor);
    const index = wheelSegmentAt(cursor, options.length, DEAD_ZONE_PX);
    const hit = index === undefined ? undefined : options[index]?.id;
    if (hit !== undefined && hit !== selected) {
      selected = hit;
      deps.view.select(hit);
    }
  };

  const onLeave = (): void => {
    openingPress = false;
    pickClickHeld = false;
    close();
  };
  const onLockChange = (): void => {
    if (deps.doc.pointerLockElement === null) onLeave();
  };

  deps.win.addEventListener('keydown', onKeyDown);
  deps.doc.addEventListener('mousedown', onMouseDown);
  deps.doc.addEventListener('mouseup', onMouseUp);
  deps.win.addEventListener('blur', onLeave);
  deps.doc.addEventListener('mousemove', onMouseMove);
  deps.doc.addEventListener('pointerlockchange', onLockChange);
  deps.doc.addEventListener('visibilitychange', onLeave);

  return {
    get isOpen(): boolean {
      return open;
    },
    get holdsFire(): boolean {
      return open || pickClickHeld;
    },
    takeOpeningPress(): boolean {
      const was = openingPress;
      openingPress = false;
      return was;
    },
    cancel: onLeave,
    dispose(): void {
      onLeave();
      deps.win.removeEventListener('keydown', onKeyDown);
      deps.doc.removeEventListener('mousedown', onMouseDown);
      deps.doc.removeEventListener('mouseup', onMouseUp);
      deps.win.removeEventListener('blur', onLeave);
      deps.doc.removeEventListener('mousemove', onMouseMove);
      deps.doc.removeEventListener('pointerlockchange', onLockChange);
      deps.doc.removeEventListener('visibilitychange', onLeave);
    },
  };
}
