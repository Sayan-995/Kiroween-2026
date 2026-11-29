/**
 * Dispatches synthetic DOM PointerEvent and MouseEvent instances so hand poses drive the existing whiteboard
 * canvas and UI the same way a mouse does. The active tool decides what a press does.
 *
 * Pose → action:
 * - hover / point: pointermove with no button; holding still over a button dwell-clicks it
 * - click right after point (middle finger raised): a click (pointerdown this frame, pointerup and click the next)
 * - pinch: pointerdown when it starts, pointermove while held, pointerup when it ends; it never clicks, so a press
 *   that stays in the dead-zone does not move what it pressed
 * - pan:   middle-button press (pointerdown button 1), so the canvas pans
 * - pause: nothing happens; the hand can be repositioned
 *
 * Every transition happens on its own frame, so a press and its release never arrive in the same task.
 */
import type { HandPose } from "./air-math.js";

type Doc = { elementFromPoint: (x: number, y: number) => Element | null };

const CLICKABLE = "button, [role='button'], a, input, select, textarea, [data-clickable='true']";

export interface AirDispatcherOptions {
  /** Pointer identifier for synthetic events */
  readonly pointerId?: number | undefined;
  /** Milliseconds hovering on a button to trigger dwell click (default: 800ms) */
  readonly dwellThresholdMs?: number | undefined;
  /** Maximum jitter radius in pixels while dwelling (default: 18px) */
  readonly dwellRadius?: number | undefined;
  /** Pixels a pinch must travel before it moves anything; inside it the press stays at its start (default: 10px) */
  readonly pressDeadZonePx?: number | undefined;
  /** Pixels the cursor must go past a hovered button's edge before another element takes over (default: 8px) */
  readonly stickyPx?: number | undefined;
  /** Milliseconds the hand may vanish before an ongoing press or pan is released (default: 150ms) */
  readonly lostGraceMs?: number | undefined;
  /** Custom document / element resolver (for testing or shadow DOM) */
  readonly doc?: Doc | undefined;
}

interface Press {
  readonly target: Element;
  readonly start: { x: number; y: number };
  moved: boolean;
}

export class AirPointerDispatcher {
  private press: Press | null = null;
  /** Second half of a middle-finger click, sent on the frame after its pointerdown. */
  private pendingClick: { target: Element; x: number; y: number } | null = null;
  private prevPose: HandPose = "hover";
  /** Button the cursor is on; it stays the target until the cursor leaves its box by more than stickyPx. */
  private stickyButton: Element | null = null;
  private panTarget: Element | null = null;
  private last = { x: 0, y: 0 };
  private lostMs = 0;

  // Dwell click state (on buttons)
  private dwellTarget: Element | null = null;
  private dwellStartPos: { x: number; y: number } | null = null;
  private dwellElapsedMs = 0;
  private dwellProgressRatio = 0;
  private dwellCooldownMs = 0;

  private readonly pointerId: number;
  private readonly dwellThresholdMs: number;
  private readonly dwellRadius: number;
  private readonly pressDeadZonePx: number;
  private readonly lostGraceMs: number;
  private readonly stickyPx: number;
  private readonly doc?: Doc | undefined;

  constructor(options?: AirDispatcherOptions) {
    this.pointerId = options?.pointerId ?? 1;
    this.dwellThresholdMs = options?.dwellThresholdMs ?? 800;
    this.dwellRadius = options?.dwellRadius ?? 18;
    this.pressDeadZonePx = options?.pressDeadZonePx ?? 10;
    this.lostGraceMs = options?.lostGraceMs ?? 150;
    this.stickyPx = options?.stickyPx ?? 8;
    this.doc = options?.doc;
  }

  /** Called every tracked frame with the confirmed pose and the smoothed cursor position. */
  public update(x: number, y: number, pose: HandPose, deltaMs = 33): void {
    const doc = this.doc ?? (typeof document !== "undefined" ? document : undefined);
    if (!doc) return;

    const roundX = Math.round(x);
    const roundY = Math.round(y);
    this.last = { x: roundX, y: roundY };
    this.lostMs = 0;
    // Only a middle finger raised from a held point clicks; reaching click from a pinch, palm or fist does not.
    const clicks = pose === "click" && this.prevPose === "point";
    this.prevPose = pose;

    if (this.pendingClick) {
      this.finishClick(true);
      return;
    }

    // Leaving a pose releases it, and that is all this frame does.
    if (pose !== "pinch" && this.press) {
      this.release(doc, roundX, roundY);
      return;
    }
    if (pose !== "pan" && this.panTarget) {
      this.endPan(roundX, roundY);
      return;
    }

    if (pose === "pinch") {
      this.resetDwell();
      if (this.press) this.movePress(roundX, roundY);
      else this.startPress(doc, roundX, roundY);
      return;
    }
    if (pose === "pan") {
      this.resetDwell();
      if (this.panTarget) {
        this.dispatchPointer(this.panTarget, "pointermove", roundX, roundY, 4, -1);
      } else {
        this.panTarget = doc.elementFromPoint(roundX, roundY);
        if (this.panTarget) this.dispatchPointer(this.panTarget, "pointerdown", roundX, roundY, 4, 1);
      }
      return;
    }
    if (pose === "click") {
      this.resetDwell();
      const target = clicks ? this.hoverTarget(doc, roundX, roundY) : null;
      if (target) {
        this.dispatchPointer(target, "pointerdown", roundX, roundY, 1, 0);
        this.pendingClick = { target, x: roundX, y: roundY };
      }
      return;
    }
    if (pose === "pause") {
      this.resetDwell();
      return;
    }

    const currentElement = this.hoverTarget(doc, roundX, roundY);
    if (currentElement) this.dispatchPointer(currentElement, "pointermove", roundX, roundY, 0, -1);
    this.processDwell(currentElement, roundX, roundY, deltaMs);
  }

  /** Called on frames without a hand. Returns true once the grace period is over and everything was released. */
  public lost(deltaMs: number): boolean {
    this.lostMs += deltaMs;
    if (this.lostMs < this.lostGraceMs) return false;
    this.reset();
    return true;
  }

  /** Releases any press or pan without clicking (tracking lost or Air Mode closed). */
  public reset(): void {
    const doc = this.doc ?? (typeof document !== "undefined" ? document : undefined);
    if (this.press && doc) this.release(doc, this.last.x, this.last.y);
    this.press = null;
    if (this.pendingClick) this.finishClick(false);
    this.prevPose = "hover";
    this.stickyButton = null;
    if (this.panTarget) this.endPan(this.last.x, this.last.y);
    this.lostMs = 0;
    this.resetDwell();
  }

  public get isPressed(): boolean {
    return this.press !== null;
  }

  public get dwellProgress(): number {
    return this.dwellProgressRatio;
  }

  /**
   * Element under the cursor for hover and clicks. A button keeps the cursor until it is more than stickyPx outside
   * the button's box, so hand jitter at a border cannot hop between neighbouring buttons (such as colour swatches).
   */
  private hoverTarget(doc: Doc, x: number, y: number): Element | null {
    const under = doc.elementFromPoint(x, y);
    const button = under?.closest?.(CLICKABLE) ?? null;
    const sticky = this.stickyButton;
    if (sticky && button !== sticky && sticky.isConnected !== false && typeof sticky.getBoundingClientRect === "function") {
      const r = sticky.getBoundingClientRect();
      const m = this.stickyPx;
      if (x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m) return sticky;
    }
    this.stickyButton = button;
    return under;
  }

  private startPress(doc: Doc, x: number, y: number): void {
    const target = doc.elementFromPoint(x, y);
    if (!target) return;
    this.press = { target, start: { x, y }, moved: false };
    this.dispatchPointer(target, "pointerdown", x, y, 1, 0);
  }

  private movePress(x: number, y: number): void {
    const press = this.press!;
    if (!press.moved && Math.hypot(x - press.start.x, y - press.start.y) <= this.pressDeadZonePx) return;
    press.moved = true;
    // Moves go to the pressed element, as with touch input's implicit capture.
    this.dispatchPointer(press.target, "pointermove", x, y, 1, -1);
  }

  private release(doc: Doc, x: number, y: number): void {
    const press = this.press!;
    this.press = null;
    const at = press.moved ? { x, y } : press.start;
    // The release goes to what is under the cursor when that is on the same drawing (so an arrow dropped on a
    // shape finds it); otherwise to the pressed element, so the canvas always sees its press end.
    const under = doc.elementFromPoint(at.x, at.y);
    const surface = press.target.closest?.("svg") ?? null;
    const upTarget = under && surface && under.closest?.("svg") === surface ? under : press.target;
    this.dispatchPointer(upTarget, "pointerup", at.x, at.y, 0, 0);
    this.resetDwell();
  }

  private finishClick(click: boolean): void {
    const { target, x, y } = this.pendingClick!;
    this.pendingClick = null;
    this.dispatchPointer(target, "pointerup", x, y, 0, 0);
    if (click) {
      this.dispatchClick(target, x, y);
      // The button just clicked must not dwell-click again straight away.
      this.dwellCooldownMs = 1200;
    }
  }

  private endPan(x: number, y: number): void {
    this.dispatchPointer(this.panTarget!, "pointerup", x, y, 0, 1);
    this.panTarget = null;
    this.resetDwell();
  }

  /**
   * Processes dwell (holding still over a button) to automatically click after dwellThresholdMs.
   */
  private processDwell(
    currentElement: Element | null,
    x: number,
    y: number,
    deltaMs: number,
  ): void {
    if (!currentElement) {
      this.resetDwell();
      return;
    }

    const clickable = currentElement.closest(CLICKABLE);

    if (!clickable) {
      this.resetDwell();
      return;
    }

    if (this.dwellCooldownMs > 0) {
      this.dwellCooldownMs -= deltaMs;
      this.dwellProgressRatio = 0;
      return;
    }

    if (this.dwellTarget === clickable && this.dwellStartPos) {
      const dist = Math.hypot(x - this.dwellStartPos.x, y - this.dwellStartPos.y);
      if (dist <= this.dwellRadius) {
        this.dwellElapsedMs += deltaMs;
        this.dwellProgressRatio = Math.min(1.0, this.dwellElapsedMs / this.dwellThresholdMs);

        if (this.dwellProgressRatio >= 1.0) {
          // Trigger dwell click!
          this.dispatchPointer(clickable, "pointerdown", x, y, 1, 0);
          this.dispatchPointer(clickable, "pointerup", x, y, 0, 0);
          this.dispatchClick(clickable, x, y);

          this.dwellCooldownMs = 1200;
          this.dwellProgressRatio = 0;
          this.dwellElapsedMs = 0;
        }
      } else {
        this.dwellStartPos = { x, y };
        this.dwellElapsedMs = 0;
        this.dwellProgressRatio = 0;
      }
    } else {
      this.dwellTarget = clickable;
      this.dwellStartPos = { x, y };
      this.dwellElapsedMs = deltaMs;
      this.dwellProgressRatio = Math.min(1.0, this.dwellElapsedMs / this.dwellThresholdMs);
    }
  }

  private resetDwell(): void {
    this.dwellTarget = null;
    this.dwellStartPos = null;
    this.dwellElapsedMs = 0;
    this.dwellProgressRatio = 0;
  }

  private dispatchPointer(
    target: Element,
    type: "pointerdown" | "pointermove" | "pointerup",
    clientX: number,
    clientY: number,
    buttons: number,
    button: number,
  ): void {
    const isCustom = typeof PointerEvent === "undefined";
    const Ctor = isCustom ? CustomEvent : PointerEvent;
    const event = new Ctor(type, {
      clientX,
      clientY,
      screenX: clientX,
      screenY: clientY,
      button,
      buttons,
      pointerId: this.pointerId,
      pointerType: "touch",
      isPrimary: true,
      bubbles: true,
      cancelable: true,
      view: typeof window !== "undefined" ? window : undefined,
    } as PointerEventInit);
    if (isCustom) {
      try {
        Object.assign(event, {
          clientX,
          clientY,
          screenX: clientX,
          screenY: clientY,
          button,
          buttons,
          pointerId: this.pointerId,
          pointerType: "touch",
          isPrimary: true,
        });
      } catch {
        // Fallback for strict environments
      }
    }
    target.dispatchEvent(event);
  }

  private dispatchClick(target: Element, clientX: number, clientY: number): void {
    const isCustom = typeof MouseEvent === "undefined";
    const Ctor = isCustom ? CustomEvent : MouseEvent;
    const clickEvent = new Ctor("click", {
      clientX,
      clientY,
      screenX: clientX,
      screenY: clientY,
      button: 0,
      buttons: 0,
      bubbles: true,
      cancelable: true,
      view: typeof window !== "undefined" ? window : undefined,
    } as MouseEventInit);
    if (isCustom) {
      try {
        Object.assign(clickEvent, {
          clientX,
          clientY,
          screenX: clientX,
          screenY: clientY,
          button: 0,
          buttons: 0,
        });
      } catch {
        // Fallback for strict environments
      }
    }
    target.dispatchEvent(clickEvent);
  }
}
