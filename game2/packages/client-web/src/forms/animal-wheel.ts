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
  /** Called when T is let go with an animal lit. */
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

/**
 * The animal choice of the T key. Pressing T as the soldier opens a ring of animals with the first one lit. The mouse moves
 * a dot over the ring (the view stays still) and the animal in that direction lights up. Letting go of T changes into the
 * lit animal. Leaving the page, losing the pointer or pressing Escape closes the ring without a change.
 */
export function createAnimalWheel(deps: AnimalWheelDeps): AnimalWheel {
  let open = false;
  let openingPress = false;
  let options: readonly AnimalOption[] = [];
  let selected: FormId | undefined;
  let cursor: WheelPoint = { x: 0, y: 0 };

  const close = (): void => {
    if (!open) return;
    open = false;
    deps.view.hide();
    deps.onOpenChange(false);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Escape' && open) {
      close();
      return;
    }
    if (event.code !== 'KeyT' || event.repeat || open) return;
    const target = event.target as { tagName?: string } | null;
    if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA') return;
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

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.code !== 'KeyT' || !open) return;
    const chosen = selected;
    close();
    if (chosen !== undefined) deps.onPick(chosen);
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
    close();
  };
  const onLockChange = (): void => {
    if (deps.doc.pointerLockElement === null) onLeave();
  };

  deps.win.addEventListener('keydown', onKeyDown);
  deps.win.addEventListener('keyup', onKeyUp);
  deps.win.addEventListener('blur', onLeave);
  deps.doc.addEventListener('mousemove', onMouseMove);
  deps.doc.addEventListener('pointerlockchange', onLockChange);
  deps.doc.addEventListener('visibilitychange', onLeave);

  return {
    get isOpen(): boolean {
      return open;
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
      deps.win.removeEventListener('keyup', onKeyUp);
      deps.win.removeEventListener('blur', onLeave);
      deps.doc.removeEventListener('mousemove', onMouseMove);
      deps.doc.removeEventListener('pointerlockchange', onLockChange);
      deps.doc.removeEventListener('visibilitychange', onLeave);
    },
  };
}
