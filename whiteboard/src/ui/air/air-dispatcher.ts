/**
 * Dispatches synthetic DOM PointerEvent, MouseEvent, and KeyboardEvent instances
 * so hand gestures seamlessly drive the existing Whiteboard canvas and UI.
 *
 * Supported Gestures:
 * 1. Index Finger -> Movement / Hover (pointermove, buttons: 0)
 * 2. Pinch (Index + Thumb) -> Press / Draw / Tap (pointerdown, pointermove buttons: 1, pointerup, click)
 * 3. Index + Middle Together -> Drag (pointerdown, pointermove buttons: 1, pointerup)
 * 4. Open Palm (5 fingers) -> Pan Canvas (pointerdown, pointermove button: 1, buttons: 4)
 * 5. Thumbs Up -> Undo (Ctrl+Z)
 * 6. Fist -> Standby / Pause
 * 7. Button Hover -> Dwell-to-select (650ms progress ring)
 */

export interface AirDispatcherOptions {
  /** Maximum movement distance in pixels to still trigger a click upon release */
  readonly clickSlop?: number | undefined;
  /** Pointer identifier for synthetic events */
  readonly pointerId?: number | undefined;
  /** Milliseconds hovering on a button to trigger dwell click (default: 650ms) */
  readonly dwellThresholdMs?: number | undefined;
  /** Maximum jitter radius in pixels while dwelling (default: 18px) */
  readonly dwellRadius?: number | undefined;
  /** Custom document / element resolver (for testing or shadow DOM) */
  readonly doc?: { elementFromPoint: (x: number, y: number) => Element | null } | undefined;
  /** Holo-board callback when fist is held to cycle drawing color */
  readonly onCycleColor?: (() => void) | undefined;
  /** Holo-board callback when rock sign (🤘) is held to clear canvas / erase */
  readonly onClearCanvas?: (() => void) | undefined;
}

export class AirPointerDispatcher {
  // Pinch & Point (Press & Draw / Tap) state
  private isPinchingDown = false;
  private pinchDownPos: { x: number; y: number } | null = null;
  private pinchActiveTarget: Element | null = null;

  // Two-Finger Drag state
  private isDraggingDown = false;
  private dragActiveTarget: Element | null = null;

  // Open Palm Pan state
  private isPanning = false;
  private panTarget: Element | null = null;

  // Thumbs Up Undo state
  private thumbsUpElapsedMs = 0;
  private thumbsUpCooldownMs = 0;

  // Holo-board Fist Color Cycle state
  private fistElapsedMs = 0;
  private fistCooldownMs = 0;

  // Holo-board Rock Sign (🤘) Clear Canvas state
  private rockSignElapsedMs = 0;
  private rockSignCooldownMs = 0;

  // Dwell click state (on buttons)
  private dwellTarget: Element | null = null;
  private dwellStartPos: { x: number; y: number } | null = null;
  private dwellElapsedMs = 0;
  private dwellProgressRatio = 0;
  private dwellCooldownMs = 0;

  private readonly clickSlop: number;
  private readonly pointerId: number;
  private readonly dwellThresholdMs: number;
  private readonly dwellRadius: number;
  private readonly doc?: { elementFromPoint: (x: number, y: number) => Element | null } | undefined;
  private readonly options?: AirDispatcherOptions | undefined;

  constructor(options?: AirDispatcherOptions) {
    this.options = options;
    this.clickSlop = options?.clickSlop ?? 14;
    this.pointerId = options?.pointerId ?? 1;
    this.dwellThresholdMs = options?.dwellThresholdMs ?? 650;
    this.dwellRadius = options?.dwellRadius ?? 18;
    this.doc = options?.doc;
  }

  /**
   * Main dispatch loop called every tracked video frame.
   */
  public update(
    x: number,
    y: number,
    isPinching: boolean,
    isDragging: boolean,
    isOpenPalm = false,
    isThumbsUp = false,
    isFist = false,
    deltaMs = 33,
    isPointing = false,
    isRockSign = false,
  ): void {
    const doc = this.doc ?? (typeof document !== "undefined" ? document : undefined);
    if (!doc) return;

    const roundX = Math.round(x);
    const roundY = Math.round(y);
    const currentElement = doc.elementFromPoint(roundX, roundY);

    // Cooldown management
    if (this.thumbsUpCooldownMs > 0) {
      this.thumbsUpCooldownMs -= deltaMs;
    }
    if (this.fistCooldownMs > 0) {
      this.fistCooldownMs -= deltaMs;
    }
    if (this.rockSignCooldownMs > 0) {
      this.rockSignCooldownMs -= deltaMs;
    }

    const isDrawing = isPointing || isPinching;

    let didReleaseActiveGesture = false;

    // Release any active states that are no longer engaged
    if (!isDrawing && this.isPinchingDown) {
      const target = this.pinchActiveTarget ?? currentElement;
      if (target) {
        this.dispatchPointer(target, "pointerup", roundX, roundY, 0, 0);

        if (this.pinchDownPos) {
          const moveDist = Math.hypot(roundX - this.pinchDownPos.x, roundY - this.pinchDownPos.y);
          if (moveDist <= this.clickSlop) {
            this.dispatchClick(target, roundX, roundY);
          }
        }
      }

      this.isPinchingDown = false;
      this.pinchDownPos = null;
      this.pinchActiveTarget = null;
      didReleaseActiveGesture = true;
    }

    if (!isDragging && this.isDraggingDown) {
      const target = this.dragActiveTarget ?? currentElement;
      if (target) {
        this.dispatchPointer(target, "pointerup", roundX, roundY, 0, 0);
      }
      this.isDraggingDown = false;
      this.dragActiveTarget = null;
      didReleaseActiveGesture = true;
    }

    if (!isOpenPalm && this.isPanning) {
      const target = this.panTarget ?? currentElement;
      if (target) {
        this.dispatchPointer(target, "pointerup", roundX, roundY, 0, 1);
      }
      this.isPanning = false;
      this.panTarget = null;
      didReleaseActiveGesture = true;
    }

    if (didReleaseActiveGesture) {
      this.resetDwell();
      return;
    }

    // 0. Fist -> Holo-Board Color Cycle / Pause
    if (isFist && !isDrawing) {
      this.reset();
      this.fistElapsedMs += deltaMs;
      if (this.fistElapsedMs >= 400 && this.fistCooldownMs <= 0) {
        this.options?.onCycleColor?.();
        this.fistCooldownMs = 800; // 800ms cooldown
        this.fistElapsedMs = 0;
      }
      return;
    } else {
      this.fistElapsedMs = 0;
    }

    // Holo-Board Rock Sign (🤘) -> Clear Canvas
    if (isRockSign && !isDrawing) {
      this.resetDwell();
      this.rockSignElapsedMs += deltaMs;
      if (this.rockSignElapsedMs >= 400 && this.rockSignCooldownMs <= 0) {
        this.options?.onClearCanvas?.();
        this.rockSignCooldownMs = 1500; // 1.5s cooldown
        this.rockSignElapsedMs = 0;
      }
      return;
    } else {
      this.rockSignElapsedMs = 0;
    }

    // 1. Thumbs Up -> Undo Action (Ctrl+Z)
    if (isThumbsUp && !isDrawing && !isDragging) {
      this.thumbsUpElapsedMs += deltaMs;
      if (this.thumbsUpElapsedMs >= 350 && this.thumbsUpCooldownMs <= 0) {
        this.dispatchUndo();
        this.thumbsUpCooldownMs = 1200; // 1.2s cooldown
        this.thumbsUpElapsedMs = 0;
      }
      return;
    } else {
      this.thumbsUpElapsedMs = 0;
    }

    // 2. Open Palm -> Pan Canvas (Middle Mouse button: 1, buttons: 4)
    if (isOpenPalm && !isDrawing && !isDragging) {
      this.resetDwell();
      if (!this.isPanning) {
        this.isPanning = true;
        this.panTarget = currentElement;
        if (this.panTarget) {
          this.dispatchPointer(this.panTarget, "pointerdown", roundX, roundY, 4, 1);
        }
      } else {
        const target = this.panTarget ?? currentElement;
        if (target) {
          this.dispatchPointer(target, "pointermove", roundX, roundY, 4, 1);
        }
      }
      return;
    }

    // 3. Holo-Board Point (Index alone) or Pinch (Index + Thumb) -> Press / Draw / Tap
    if (isDrawing) {
      this.resetDwell();
      if (!this.isPinchingDown) {
        // Drawing started -> POINTERDOWN
        this.isPinchingDown = true;
        this.pinchDownPos = { x: roundX, y: roundY };
        this.pinchActiveTarget = currentElement;

        if (this.pinchActiveTarget) {
          this.dispatchPointer(this.pinchActiveTarget, "pointerdown", roundX, roundY, 1, 0);
        }
      } else {
        // Drawing held and moved -> POINTERMOVE (buttons: 1)
        const target = this.pinchActiveTarget ?? currentElement;
        if (target) {
          this.dispatchPointer(target, "pointermove", roundX, roundY, 1, 0);
        }
      }
      return;
    }

    // 4. Two-Finger Drag (Index + Middle together) -> Drag objects / selection
    if (isDragging) {
      this.resetDwell();
      if (!this.isDraggingDown) {
        this.isDraggingDown = true;
        this.dragActiveTarget = currentElement;
        if (this.dragActiveTarget) {
          this.dispatchPointer(this.dragActiveTarget, "pointerdown", roundX, roundY, 1, 0);
        }
      } else {
        const target = this.dragActiveTarget ?? currentElement;
        if (target) {
          this.dispatchPointer(target, "pointermove", roundX, roundY, 1, 0);
        }
      }
      return;
    }

    // 5. Index Finger Movement -> Hover (pointermove, buttons: 0)
    if (currentElement) {
      this.dispatchPointer(currentElement, "pointermove", roundX, roundY, 0, -1);
    }

    // 6. Dwell-to-click on interactive buttons
    this.processDwell(currentElement, roundX, roundY, deltaMs);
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

    const clickable = currentElement.closest(
      "button, [role='button'], a, input, select, textarea, [data-clickable='true']",
    );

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

  public resetDwell(): void {
    this.dwellTarget = null;
    this.dwellStartPos = null;
    this.dwellElapsedMs = 0;
    this.dwellProgressRatio = 0;
  }

  /**
   * Resets active gesture states if tracking is lost or Air Mode is disabled.
   */
  public reset(): void {
    if (this.isPinchingDown && this.pinchActiveTarget && this.pinchDownPos) {
      this.dispatchPointer(
        this.pinchActiveTarget,
        "pointerup",
        this.pinchDownPos.x,
        this.pinchDownPos.y,
        0,
        0,
      );
    }
    if (this.isDraggingDown && this.dragActiveTarget) {
      this.dispatchPointer(this.dragActiveTarget, "pointerup", 0, 0, 0, 0);
    }
    if (this.isPanning && this.panTarget) {
      this.dispatchPointer(this.panTarget, "pointerup", 0, 0, 0, 1);
    }

    this.isPinchingDown = false;
    this.pinchDownPos = null;
    this.pinchActiveTarget = null;

    this.isDraggingDown = false;
    this.dragActiveTarget = null;

    this.isPanning = false;
    this.panTarget = null;

    this.thumbsUpElapsedMs = 0;
    this.fistElapsedMs = 0;
    this.rockSignElapsedMs = 0;
    this.resetDwell();
  }

  public get isPinching(): boolean {
    return this.isPinchingDown;
  }

  public get isDragging(): boolean {
    return this.isDraggingDown;
  }

  public get dwellProgress(): number {
    return this.dwellProgressRatio;
  }

  public get isDwelling(): boolean {
    return this.dwellProgressRatio > 0.05;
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

  private dispatchUndo(): void {
    if (typeof window === "undefined") return;
    const event = new KeyboardEvent("keydown", {
      key: "z",
      code: "KeyZ",
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    window.dispatchEvent(event);
  }
}
