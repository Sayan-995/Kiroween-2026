import { describe, expect, it, vi } from "vitest";
import {
  LANDMARK_INDEX,
  Landmark,
  applyAdaptiveEma,
  applyEma,
  calculateIndexMiddleDistance,
  calculateNormalizedPinch,
  clamp,
  euclideanDistance,
  evaluateDragHysteresis,
  evaluatePinchHysteresis,
  getExtendedFingers,
  isOpenPalmGesture,
  isPointingGesture,
  isRockSignGesture,
  isFistGesture,
  isThumbsUpGesture,
  mapLandmarkToScreen,
  CursorStabilizer,
} from "../src/ui/air/air-math.js";
import { AirPointerDispatcher } from "../src/ui/air/air-dispatcher.js";

function createMockHand(
  thumbTip: { x: number; y: number },
  indexTip: { x: number; y: number },
  wrist = { x: 0.5, y: 0.8 },
  middleMcp = { x: 0.5, y: 0.5 },
  middleTip = { x: 0.5, y: 0.3 },
): Landmark[] {
  const landmarks: Landmark[] = new Array(21).fill(null).map(() => ({ x: 0, y: 0, z: 0 }));
  landmarks[LANDMARK_INDEX.WRIST] = wrist;
  landmarks[LANDMARK_INDEX.MIDDLE_MCP] = middleMcp;
  landmarks[LANDMARK_INDEX.THUMB_TIP] = thumbTip;
  landmarks[LANDMARK_INDEX.INDEX_TIP] = indexTip;
  landmarks[LANDMARK_INDEX.MIDDLE_TIP] = middleTip;
  return landmarks;
}

describe("Air Tracking Math & Gestures", () => {
  it("clamps values within bounds", () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-2, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });

  it("calculates Euclidean 2D distance", () => {
    expect(euclideanDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it("calculates normalized pinch distance invariant to hand distance from camera", () => {
    const hand1 = createMockHand(
      { x: 0.5, y: 0.4 },
      { x: 0.52, y: 0.41 },
      { x: 0.5, y: 0.8 },
      { x: 0.5, y: 0.5 },
    );

    const hand2 = createMockHand(
      { x: 0.5, y: 0.4 },
      { x: 0.54, y: 0.42 },
      { x: 0.5, y: 0.8 },
      { x: 0.5, y: 0.2 }, // 2x span
    );

    const pinch1 = calculateNormalizedPinch(hand1);
    const pinch2 = calculateNormalizedPinch(hand2);

    expect(pinch1.distance).toBeCloseTo(pinch2.distance, 4);
    expect(pinch1.distance).toBeLessThan(0.2); // Pinched
  });

  it("detects two fingers together (index and middle) for dragging", () => {
    const fingersJoined = createMockHand(
      { x: 0.4, y: 0.6 },
      { x: 0.5, y: 0.3 },
      { x: 0.5, y: 0.8 },
      { x: 0.5, y: 0.5 },
      { x: 0.52, y: 0.31 }, // Index & Middle close together
    );

    const dist = calculateIndexMiddleDistance(fingersJoined);
    expect(dist).toBeLessThan(0.24);

    const isDragging = evaluateDragHysteresis(dist, false);
    expect(isDragging).toBe(true);
  });

  it("evaluates pinch with hysteresis to prevent flicker", () => {
    let isPinched = false;
    isPinched = evaluatePinchHysteresis(0.32, isPinched);
    expect(isPinched).toBe(false);

    isPinched = evaluatePinchHysteresis(0.20, isPinched);
    expect(isPinched).toBe(true);

    isPinched = evaluatePinchHysteresis(0.33, isPinched);
    expect(isPinched).toBe(true);

    isPinched = evaluatePinchHysteresis(0.42, isPinched);
    expect(isPinched).toBe(false);
  });

  it("detects extended finger states and gestures (palm, fist, thumbs up)", () => {
    const wrist = { x: 0.5, y: 0.9 };
    // Open palm: all tips far from wrist
    const openHand: Landmark[] = new Array(21).fill(null).map(() => ({ x: 0.5, y: 0.5 }));
    openHand[LANDMARK_INDEX.WRIST] = wrist;
    openHand[LANDMARK_INDEX.THUMB_MCP] = { x: 0.4, y: 0.7 };
    openHand[LANDMARK_INDEX.THUMB_IP] = { x: 0.35, y: 0.65 };
    openHand[LANDMARK_INDEX.THUMB_TIP] = { x: 0.25, y: 0.55 };
    openHand[LANDMARK_INDEX.PINKY_MCP] = { x: 0.6, y: 0.65 };

    openHand[LANDMARK_INDEX.INDEX_PIP] = { x: 0.45, y: 0.55 };
    openHand[LANDMARK_INDEX.INDEX_TIP] = { x: 0.45, y: 0.2 }; // Far from wrist

    openHand[LANDMARK_INDEX.MIDDLE_PIP] = { x: 0.5, y: 0.55 };
    openHand[LANDMARK_INDEX.MIDDLE_TIP] = { x: 0.5, y: 0.15 };

    openHand[LANDMARK_INDEX.RING_PIP] = { x: 0.55, y: 0.55 };
    openHand[LANDMARK_INDEX.RING_TIP] = { x: 0.55, y: 0.2 };

    openHand[LANDMARK_INDEX.PINKY_PIP] = { x: 0.6, y: 0.6 };
    openHand[LANDMARK_INDEX.PINKY_TIP] = { x: 0.6, y: 0.25 };

    const fingers = getExtendedFingers(openHand);
    expect(isOpenPalmGesture(fingers)).toBe(true);
    expect(isFistGesture(fingers)).toBe(false);

    // Closed fist: all tips close to palm/wrist
    const fistHand: Landmark[] = new Array(21).fill(null).map(() => ({ x: 0.5, y: 0.5 }));
    fistHand[LANDMARK_INDEX.WRIST] = wrist;
    fistHand[LANDMARK_INDEX.THUMB_MCP] = { x: 0.4, y: 0.7 };
    fistHand[LANDMARK_INDEX.THUMB_IP] = { x: 0.4, y: 0.65 };
    fistHand[LANDMARK_INDEX.THUMB_TIP] = { x: 0.42, y: 0.65 }; // Tucked
    fistHand[LANDMARK_INDEX.PINKY_MCP] = { x: 0.6, y: 0.65 };

    fistHand[LANDMARK_INDEX.INDEX_PIP] = { x: 0.45, y: 0.55 };
    fistHand[LANDMARK_INDEX.INDEX_TIP] = { x: 0.45, y: 0.6 }; // Curled down

    fistHand[LANDMARK_INDEX.MIDDLE_PIP] = { x: 0.5, y: 0.55 };
    fistHand[LANDMARK_INDEX.MIDDLE_TIP] = { x: 0.5, y: 0.6 };

    fistHand[LANDMARK_INDEX.RING_PIP] = { x: 0.55, y: 0.55 };
    fistHand[LANDMARK_INDEX.RING_TIP] = { x: 0.55, y: 0.6 };

    fistHand[LANDMARK_INDEX.PINKY_PIP] = { x: 0.6, y: 0.6 };
    fistHand[LANDMARK_INDEX.PINKY_TIP] = { x: 0.6, y: 0.62 };

    const fistFingers = getExtendedFingers(fistHand);
    expect(isFistGesture(fistFingers)).toBe(true);
    expect(isOpenPalmGesture(fistFingers)).toBe(false);
  });

  it("stabilizer dampens micro-tremors and freezes cursor briefly on pinch contact", () => {
    const stabilizer = new CursorStabilizer(4.0);

    // Initial position
    stabilizer.filter(100, 100, 0.033, false);

    // Micro tremor without pinch (dampened)
    const tremored = stabilizer.filter(102, 102, 0.033, false);
    expect(Math.abs(tremored.x - 100)).toBeLessThan(1.0);

    // Pinch engagement: freezes coordinate to contact anchor
    const pinched = stabilizer.filter(104, 104, 0.033, true);
    expect(pinched.x).toBeCloseTo(tremored.x, 0.1);
  });

  it("applies Exponential Moving Average smoothing", () => {
    const smoothed = applyEma(100, 200, 0.25);
    expect(smoothed).toBe(125);
  });

  it("applies adaptive EMA to damp jitter at low speed and track fast at high speed", () => {
    const jitterSmoothed = applyAdaptiveEma(100, 101, 0.2, 0.8, 20);
    expect(jitterSmoothed - 100).toBeLessThan(0.3);

    const swipeSmoothed = applyAdaptiveEma(100, 150, 0.2, 0.8, 20);
    expect(swipeSmoothed - 100).toBe(40);
  });
});

describe("AirPointerDispatcher", () => {
  it("recognizes pinch as press, tracks movement for drawing, and fires click on quick tap release", () => {
    const eventsFired: string[] = [];

    const mockElement = new EventTarget() as unknown as Element;
    (mockElement as any).closest = vi.fn().mockReturnValue(null);
    mockElement.addEventListener("pointerdown", () => eventsFired.push("pointerdown"));
    mockElement.addEventListener("pointermove", () => eventsFired.push("pointermove"));
    mockElement.addEventListener("pointerup", () => eventsFired.push("pointerup"));
    mockElement.addEventListener("click", () => eventsFired.push("click"));

    const mockDoc = {
      elementFromPoint: vi.fn().mockReturnValue(mockElement),
    };

    const dispatcher = new AirPointerDispatcher({ clickSlop: 14, doc: mockDoc });

    // 1. Hover
    dispatcher.update(100, 100, false, false);
    expect(eventsFired).toContain("pointermove");

    // 2. Pinch down (Press)
    eventsFired.length = 0;
    dispatcher.update(100, 100, true, false);
    expect(eventsFired).toEqual(["pointerdown"]);
    expect(dispatcher.isPinching).toBe(true);

    // 3. Move while pinched (Drawing / Freehand movement)
    eventsFired.length = 0;
    dispatcher.update(105, 105, true, false);
    expect(eventsFired).toEqual(["pointermove"]);

    // 4. Pinch release (moved 7px, within 14px slop -> fires tap click!)
    eventsFired.length = 0;
    dispatcher.update(105, 105, false, false);
    expect(eventsFired).toEqual(["pointerup", "click"]);
    expect(dispatcher.isPinching).toBe(false);
  });

  it("does not fire click if user made a long drawing stroke while pinched", () => {
    const eventsFired: string[] = [];
    const mockElement = new EventTarget() as unknown as Element;
    (mockElement as any).closest = vi.fn().mockReturnValue(null);
    mockElement.addEventListener("pointerdown", () => eventsFired.push("pointerdown"));
    mockElement.addEventListener("pointermove", () => eventsFired.push("pointermove"));
    mockElement.addEventListener("pointerup", () => eventsFired.push("pointerup"));
    mockElement.addEventListener("click", () => eventsFired.push("click"));

    const mockDoc = { elementFromPoint: vi.fn().mockReturnValue(mockElement) };
    const dispatcher = new AirPointerDispatcher({ clickSlop: 14, doc: mockDoc });

    // Pinch down at (100, 100)
    dispatcher.update(100, 100, true, false);
    // Draw long stroke to (250, 250) (distance 212px >> 14px)
    dispatcher.update(250, 250, true, false);

    // Release stroke
    eventsFired.length = 0;
    dispatcher.update(250, 250, false, false);
    expect(eventsFired).toEqual(["pointerup"]); // No accidental click on stroke release!
  });

  it("supports two-finger drag (index and middle together)", () => {
    const eventsFired: string[] = [];
    const mockElement = new EventTarget() as unknown as Element;
    (mockElement as any).closest = vi.fn().mockReturnValue(null);
    mockElement.addEventListener("pointerdown", () => eventsFired.push("pointerdown"));
    mockElement.addEventListener("pointermove", () => eventsFired.push("pointermove"));
    mockElement.addEventListener("pointerup", () => eventsFired.push("pointerup"));

    const mockDoc = { elementFromPoint: vi.fn().mockReturnValue(mockElement) };
    const dispatcher = new AirPointerDispatcher({ doc: mockDoc });

    // Two fingers joined: drag down
    dispatcher.update(100, 100, false, true);
    expect(eventsFired).toEqual(["pointerdown"]);
    expect(dispatcher.isDragging).toBe(true);

    // Move drag
    eventsFired.length = 0;
    dispatcher.update(120, 120, false, true);
    expect(eventsFired).toEqual(["pointermove"]);

    // Release drag
    eventsFired.length = 0;
    dispatcher.update(120, 120, false, false);
    expect(eventsFired).toEqual(["pointerup"]);
    expect(dispatcher.isDragging).toBe(false);
  });

  it("supports open palm to pan canvas", () => {
    const eventsFired: Array<{ type: string; button: number; buttons: number }> = [];
    const mockCanvas = new EventTarget() as unknown as Element;
    (mockCanvas as any).closest = vi.fn().mockReturnValue(null);
    mockCanvas.addEventListener("pointerdown", (e: any) =>
      eventsFired.push({ type: "pointerdown", button: e.button, buttons: e.buttons }),
    );
    mockCanvas.addEventListener("pointermove", (e: any) =>
      eventsFired.push({ type: "pointermove", button: e.button, buttons: e.buttons }),
    );
    mockCanvas.addEventListener("pointerup", (e: any) =>
      eventsFired.push({ type: "pointerup", button: e.button, buttons: e.buttons }),
    );

    const mockDoc = { elementFromPoint: vi.fn().mockReturnValue(mockCanvas) };
    const dispatcher = new AirPointerDispatcher({ doc: mockDoc });

    // Open palm active: dispatches middle-click (button: 1, buttons: 4) for pan
    dispatcher.update(100, 100, false, false, true);
    expect(eventsFired).toEqual([{ type: "pointerdown", button: 1, buttons: 4 }]);

    eventsFired.length = 0;
    dispatcher.update(120, 120, false, false, true);
    expect(eventsFired).toEqual([{ type: "pointermove", button: 1, buttons: 4 }]);

    // Palm closed: releases pan
    eventsFired.length = 0;
    dispatcher.update(120, 120, false, false, false);
    expect(eventsFired).toEqual([{ type: "pointerup", button: 1, buttons: 0 }]);
  });

  it("triggers dwell-click when holding on an interactive button", () => {
    const eventsFired: string[] = [];
    const mockButton = new EventTarget() as unknown as Element;
    (mockButton as any).closest = vi.fn().mockReturnValue(mockButton);
    mockButton.addEventListener("pointerdown", () => eventsFired.push("pointerdown"));
    mockButton.addEventListener("pointerup", () => eventsFired.push("pointerup"));
    mockButton.addEventListener("click", () => eventsFired.push("click"));

    const mockDoc = { elementFromPoint: vi.fn().mockReturnValue(mockButton) };
    const dispatcher = new AirPointerDispatcher({
      dwellThresholdMs: 200,
      dwellRadius: 10,
      doc: mockDoc,
    });

    // Hover at (200, 200) for 100ms -> progress ~0.5
    dispatcher.update(200, 200, false, false, false, false, false, 100);
    expect(dispatcher.dwellProgress).toBeCloseTo(0.5, 1);
    expect(eventsFired).toEqual([]);

    // Hover for another 120ms -> progress reaches 1.0 -> triggers click!
    dispatcher.update(200, 200, false, false, false, false, false, 120);
    expect(eventsFired).toEqual(["pointerdown", "pointerup", "click"]);
  });

  it("detects Holo-Board Point gesture and Rock sign gesture accurately", () => {
    // Point: index extended, others curled
    const pointingFingers = {
      thumb: false,
      index: true,
      middle: false,
      ring: false,
      pinky: false,
      extendedCount: 1,
    };
    expect(isPointingGesture(pointingFingers)).toBe(true);
    expect(isRockSignGesture(pointingFingers)).toBe(false);

    // Rock sign: index and pinky extended, middle and ring curled
    const rockFingers = {
      thumb: false,
      index: true,
      middle: false,
      ring: false,
      pinky: true,
      extendedCount: 2,
    };
    expect(isRockSignGesture(rockFingers)).toBe(true);
    expect(isPointingGesture(rockFingers)).toBe(false);

    // Open hand: all extended -> neither point nor rock sign
    const openHand = {
      thumb: true,
      index: true,
      middle: true,
      ring: true,
      pinky: true,
      extendedCount: 5,
    };
    expect(isPointingGesture(openHand)).toBe(false);
    expect(isRockSignGesture(openHand)).toBe(false);
  });

  it("supports Holo-Board Point gesture for continuous drawing", () => {
    const eventsFired: string[] = [];
    const mockCanvas = new EventTarget() as unknown as Element;
    (mockCanvas as any).closest = vi.fn().mockReturnValue(null);
    mockCanvas.addEventListener("pointerdown", () => eventsFired.push("pointerdown"));
    mockCanvas.addEventListener("pointermove", () => eventsFired.push("pointermove"));
    mockCanvas.addEventListener("pointerup", () => eventsFired.push("pointerup"));

    const mockDoc = { elementFromPoint: vi.fn().mockReturnValue(mockCanvas) };
    const dispatcher = new AirPointerDispatcher({ doc: mockDoc });

    // Point gesture begins (isPointing = true) -> pointerdown
    dispatcher.update(100, 100, false, false, false, false, false, 33, true);
    expect(eventsFired).toEqual(["pointerdown"]);

    // Move while pointing -> pointermove
    eventsFired.length = 0;
    dispatcher.update(110, 115, false, false, false, false, false, 33, true);
    expect(eventsFired).toEqual(["pointermove"]);

    // Un-point (e.g. open hand or rest) -> pointerup
    eventsFired.length = 0;
    dispatcher.update(110, 115, false, false, true, false, false, 33, false);
    expect(eventsFired).toEqual(["pointerup"]);
  });

  it("triggers Holo-Board fist color cycle and rock sign clear canvas callbacks", () => {
    const onCycleColor = vi.fn();
    const onClearCanvas = vi.fn();

    const mockElement = new EventTarget() as unknown as Element;
    (mockElement as any).closest = vi.fn().mockReturnValue(null);
    const mockDoc = { elementFromPoint: vi.fn().mockReturnValue(mockElement) };

    const dispatcher = new AirPointerDispatcher({
      doc: mockDoc,
      onCycleColor,
      onClearCanvas,
    });

    // Hold fist for 450ms -> triggers onCycleColor
    dispatcher.update(100, 100, false, false, false, false, true, 450);
    expect(onCycleColor).toHaveBeenCalledTimes(1);

    // Hold rock sign for 450ms -> triggers onClearCanvas
    dispatcher.update(100, 100, false, false, false, false, false, 450, false, true);
    expect(onClearCanvas).toHaveBeenCalledTimes(1);
  });
});
