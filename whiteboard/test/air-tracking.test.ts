import { describe, expect, it, vi } from "vitest";
import type { Landmark } from "../src/ui/air/air-math.js";
import {
  LANDMARK_INDEX,
  applyAdaptiveEma,
  applyEma,
  calculateNormalizedPinch,
  clamp,
  classifyPose,
  euclideanDistance,
  evaluatePinchHysteresis,
  getExtendedFingers,
  fingerExtension,
  getCursorPoint,
  isFistGesture,
  isOpenPalmGesture,
  mapLandmarkToScreen,
  CursorStabilizer,
  PoseFilter,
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

/** An upright right hand: wrist at the bottom, knuckles at y 0.6, fingertips higher when extended. */
function hand(opts: {
  curled?: boolean;
  /** Only the index is extended (middle, ring and pinky curled), as when pointing. */
  pointing?: boolean;
  /** Middle fingertip height when pointing; wrist is at 0.9 and the middle knuckle at 0.6 (0.3 is fully raised). */
  middleTipY?: number;
  thumb?: { x: number; y: number };
  indexTip?: { x: number; y: number };
}): Landmark[] {
  const lm: Landmark[] = new Array(21).fill(null).map(() => ({ x: 0.5, y: 0.5 }));
  lm[LANDMARK_INDEX.WRIST] = { x: 0.5, y: 0.9 };
  lm[LANDMARK_INDEX.THUMB_MCP] = { x: 0.4, y: 0.75 };
  const fingers = [
    [LANDMARK_INDEX.INDEX_MCP, LANDMARK_INDEX.INDEX_PIP, LANDMARK_INDEX.INDEX_TIP, 0.44],
    [LANDMARK_INDEX.MIDDLE_MCP, LANDMARK_INDEX.MIDDLE_PIP, LANDMARK_INDEX.MIDDLE_TIP, 0.5],
    [LANDMARK_INDEX.RING_MCP, LANDMARK_INDEX.RING_PIP, LANDMARK_INDEX.RING_TIP, 0.56],
    [LANDMARK_INDEX.PINKY_MCP, LANDMARK_INDEX.PINKY_PIP, LANDMARK_INDEX.PINKY_TIP, 0.62],
  ] as const;
  for (const [mcp, pip, tip, x] of fingers) {
    lm[mcp] = { x, y: 0.6 };
    lm[pip] = { x, y: 0.5 };
    const curled = opts.curled || (opts.pointing && tip !== LANDMARK_INDEX.INDEX_TIP);
    lm[tip] = curled ? { x, y: 0.72 } : { x, y: 0.3 };
  }
  if (opts.middleTipY !== undefined) lm[LANDMARK_INDEX.MIDDLE_TIP] = { x: 0.5, y: opts.middleTipY };
  lm[LANDMARK_INDEX.THUMB_TIP] = opts.thumb ?? (opts.curled ? { x: 0.48, y: 0.68 } : { x: 0.22, y: 0.6 });
  if (opts.indexTip) lm[LANDMARK_INDEX.INDEX_TIP] = opts.indexTip;
  return lm;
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
    const hand1 = createMockHand({ x: 0.5, y: 0.4 }, { x: 0.52, y: 0.41 }, { x: 0.5, y: 0.8 }, { x: 0.5, y: 0.5 });
    const hand2 = createMockHand({ x: 0.5, y: 0.4 }, { x: 0.54, y: 0.42 }, { x: 0.5, y: 0.8 }, { x: 0.5, y: 0.2 }); // 2x span
    const pinch1 = calculateNormalizedPinch(hand1);
    const pinch2 = calculateNormalizedPinch(hand2);
    expect(pinch1.distance).toBeCloseTo(pinch2.distance, 4);
    expect(pinch1.distance).toBeLessThan(0.2); // Pinched
  });

  it("counts depth in the pinch distance, so tips apart in depth do not pinch", () => {
    const flat = createMockHand({ x: 0.5, y: 0.4, z: 0 } as Landmark, { x: 0.52, y: 0.41, z: 0 } as Landmark);
    const deep = createMockHand({ x: 0.5, y: 0.4, z: 0 } as Landmark, { x: 0.52, y: 0.41, z: 0.15 } as Landmark);
    expect(calculateNormalizedPinch(flat).distance).toBeLessThan(0.24);
    expect(calculateNormalizedPinch(deep).distance).toBeGreaterThan(0.36);
  });

  it("evaluates pinch with hysteresis to prevent flicker", () => {
    let isPinched = false;
    isPinched = evaluatePinchHysteresis(0.32, isPinched);
    expect(isPinched).toBe(false);
    isPinched = evaluatePinchHysteresis(0.2, isPinched);
    expect(isPinched).toBe(true);
    isPinched = evaluatePinchHysteresis(0.33, isPinched);
    expect(isPinched).toBe(true);
    isPinched = evaluatePinchHysteresis(0.42, isPinched);
    expect(isPinched).toBe(false);
  });

  it("tells an open palm from a fist", () => {
    const open = hand({});
    expect(isOpenPalmGesture(getExtendedFingers(open))).toBe(true);
    expect(isFistGesture(open)).toBe(false);
    const fist = hand({ curled: true });
    expect(isFistGesture(fist)).toBe(true);
    expect(isOpenPalmGesture(getExtendedFingers(fist))).toBe(false);
  });

  it("classifies poses: palm pans, fist pauses even with thumb on the index, a pinch presses, else hover", () => {
    expect(classifyPose(hand({}), "hover").pose).toBe("pan");
    // Fist: the thumb lies right on the curled index, which must not read as a pinch.
    const fist = hand({ curled: true, thumb: { x: 0.45, y: 0.71 } });
    expect(classifyPose(fist, "hover").pose).toBe("pause");
    // Pinch: index tip meets the thumb tip well past the knuckle.
    const pinch = hand({ indexTip: { x: 0.4, y: 0.42 }, thumb: { x: 0.41, y: 0.43 } });
    expect(classifyPose(pinch, "hover").pose).toBe("pinch");
    // Index up, thumb tucked: neither pinch nor palm.
    const point = hand({ thumb: { x: 0.52, y: 0.65 } });
    expect(classifyPose(point, "hover").pose).toBe("hover");
  });

  it("keeps a pinch through the hysteresis band and releases beyond it", () => {
    // Tip gap of 0.09 over a palm span of ~0.3: ~0.3, between engage (0.24) and release (0.36).
    const between = hand({ indexTip: { x: 0.4, y: 0.42 }, thumb: { x: 0.31, y: 0.42 } });
    expect(classifyPose(between, "hover").pose).not.toBe("pinch");
    expect(classifyPose(between, "pinch").pose).toBe("pinch");
  });

  it("reads the middle-finger click: index alone is point, middle raised too is click, with hysteresis", () => {
    const point = hand({ pointing: true });
    expect(fingerExtension(point, LANDMARK_INDEX.MIDDLE_TIP, LANDMARK_INDEX.MIDDLE_MCP)).toBeLessThan(1.3);
    expect(classifyPose(point, "hover").pose).toBe("point");
    const peace = hand({ pointing: true, middleTipY: 0.3 }); // extension 2.0
    expect(classifyPose(peace, "point").pose).toBe("click");
    // Half raised (1.45): keeps whichever it was, and is plain hover from anything else.
    const half = hand({ pointing: true, middleTipY: 0.465 });
    expect(classifyPose(half, "click").pose).toBe("click");
    expect(classifyPose(half, "point").pose).toBe("point");
    expect(classifyPose(half, "hover").pose).toBe("hover");
    // Ring finger up as well is neither point nor click.
    const three = hand({ pointing: true, middleTipY: 0.3 });
    const ring = three.slice();
    ring[LANDMARK_INDEX.RING_TIP] = { x: 0.56, y: 0.3 };
    expect(classifyPose(ring, "point").pose).toBe("hover");
  });

  it("switches pose only after it holds for its confirm frames", () => {
    const filter = new PoseFilter({ hover: 2, point: 3, click: 3, pinch: 2, pan: 6, pause: 3 });
    expect(filter.update("hover")).toEqual({ pose: "hover", settling: false });
    // One misread frame changes nothing
    expect(filter.update("pinch")).toEqual({ pose: "hover", settling: true });
    expect(filter.update("hover")).toEqual({ pose: "hover", settling: false });
    // Two frames confirm the pinch
    filter.update("pinch");
    expect(filter.update("pinch")).toEqual({ pose: "pinch", settling: false });
    // A one-frame dropout does not release it
    expect(filter.update("hover")).toEqual({ pose: "pinch", settling: true });
    expect(filter.update("pinch")).toEqual({ pose: "pinch", settling: false });
    // Pan needs six frames
    for (let i = 0; i < 5; i++) expect(filter.update("pan").pose).toBe("pinch");
    expect(filter.update("pan").pose).toBe("pan");
  });

  it("does not hold the cursor for flicker between hover and point", () => {
    const filter = new PoseFilter({ hover: 2, point: 3, click: 3, pinch: 2, pan: 6, pause: 3 });
    expect(filter.update("point")).toEqual({ pose: "hover", settling: false });
    filter.update("point");
    expect(filter.update("point")).toEqual({ pose: "point", settling: false });
    expect(filter.update("hover")).toEqual({ pose: "point", settling: false });
    // A click being confirmed does hold it, so the click lands where it was aimed
    expect(filter.update("click")).toEqual({ pose: "point", settling: true });
  });

  it("aims with the index finger's middle joint, which raising the middle finger does not move", () => {
    const point = hand({ pointing: true });
    const peace = hand({ pointing: true, middleTipY: 0.3 });
    expect(getCursorPoint(point)).toEqual({ x: 0.44, y: 0.5 });
    expect(getCursorPoint(peace)).toEqual(getCursorPoint(point));
  });

  it("maps the camera centre to the screen centre and moves the cursor equally on both axes", () => {
    const opts = { windowWidth: 1600, windowHeight: 900, cameraAspect: 4 / 3 };
    const centre = mapLandmarkToScreen({ x: 0.5, y: 0.5 }, opts);
    expect(centre.targetX).toBeCloseTo(800);
    expect(centre.targetY).toBeCloseTo(450);
    // The same distance in camera pixels: 0.01 of the width equals 0.01 * 4/3 of the height.
    const right = mapLandmarkToScreen({ x: 0.49, y: 0.5 }, opts); // mirrored: smaller x is further right
    const down = mapLandmarkToScreen({ x: 0.5, y: 0.5 + 0.01 * (4 / 3) }, opts);
    expect(right.targetX - centre.targetX).toBeCloseTo(down.targetY - centre.targetY, 5);
  });

  it("smooths the cursor without freezing slow movement", () => {
    const stabilizer = new CursorStabilizer();
    stabilizer.filter(100, 100, 0.033);
    let p = { x: 100, y: 100 };
    // Slow drawing: 2 px per frame for 15 frames
    for (let i = 1; i <= 15; i++) p = stabilizer.filter(100 + i * 2, 100, 0.033);
    expect(p.x).toBeGreaterThan(115); // follows most of the 30 px, not a tenth of it
    expect(p.x).toBeLessThanOrEqual(130);
  });

  it("applies Exponential Moving Average smoothing", () => {
    expect(applyEma(100, 200, 0.25)).toBe(125);
  });

  it("applies adaptive EMA to damp jitter at low speed and track fast at high speed", () => {
    const jitterSmoothed = applyAdaptiveEma(100, 101, 0.2, 0.8, 20);
    expect(jitterSmoothed - 100).toBeLessThan(0.3);
    const swipeSmoothed = applyAdaptiveEma(100, 150, 0.2, 0.8, 20);
    expect(swipeSmoothed - 100).toBe(40);
  });
});

type Fired = { type: string; x: number; y: number; buttons: number; button: number };

/** One fake element under the cursor everywhere, recording what it receives. */
function setup(options?: { clickable?: boolean; dwellThresholdMs?: number }) {
  const fired: Fired[] = [];
  const el = new EventTarget() as unknown as Element;
  Object.assign(el, { closest: vi.fn().mockReturnValue(options?.clickable ? el : null) });
  for (const type of ["pointerdown", "pointermove", "pointerup", "click"]) {
    el.addEventListener(type, (e) => {
      const p = e as PointerEvent;
      fired.push({ type, x: p.clientX, y: p.clientY, buttons: p.buttons, button: p.button });
    });
  }
  const dispatcher = new AirPointerDispatcher({
    doc: { elementFromPoint: vi.fn().mockReturnValue(el) },
    dwellThresholdMs: options?.dwellThresholdMs,
  });
  return { fired, dispatcher, types: () => fired.map((f) => f.type) };
}

describe("AirPointerDispatcher", () => {
  it("hover only moves, with no button down", () => {
    const { fired, dispatcher } = setup();
    dispatcher.update(100, 100, "hover");
    expect(fired).toEqual([{ type: "pointermove", x: 100, y: 100, buttons: 0, button: -1 }]);
  });

  it("a pinch presses, drags while held and releases on a later frame, without clicking", () => {
    const { fired, dispatcher, types } = setup();
    dispatcher.update(100, 100, "pinch");
    expect(types()).toEqual(["pointerdown"]);
    expect(dispatcher.isPressed).toBe(true);
    dispatcher.update(140, 120, "pinch");
    expect(fired[1]).toMatchObject({ type: "pointermove", x: 140, y: 120, buttons: 1 });
    fired.length = 0;
    // Releasing is all that frame does: no hover move in the same task
    dispatcher.update(150, 125, "hover");
    expect(types()).toEqual(["pointerup"]);
    expect(dispatcher.isPressed).toBe(false);
    dispatcher.update(150, 125, "hover");
    expect(types()).toEqual(["pointerup", "pointermove"]);
  });

  it("a pinch that stays in the dead-zone moves nothing and does not click", () => {
    const { fired, dispatcher, types } = setup();
    dispatcher.update(100, 100, "pinch");
    dispatcher.update(106, 104, "pinch"); // jitter inside 10 px
    dispatcher.update(107, 105, "hover");
    expect(types()).toEqual(["pointerdown", "pointerup"]);
    expect(fired[1]).toMatchObject({ x: 100, y: 100 });
  });

  it("raising the middle finger from point clicks once, with press and release on separate frames", () => {
    const { fired, dispatcher, types } = setup();
    dispatcher.update(100, 100, "point");
    expect(types()).toEqual(["pointermove"]);
    dispatcher.update(100, 100, "click");
    expect(types()).toEqual(["pointermove", "pointerdown"]);
    dispatcher.update(100, 100, "click");
    expect(types()).toEqual(["pointermove", "pointerdown", "pointerup", "click"]);
    expect(fired[3]).toMatchObject({ x: 100, y: 100 });
    // Holding ✌️ does not click again; lowering and raising the middle finger does.
    dispatcher.update(100, 100, "click");
    dispatcher.update(100, 100, "point");
    dispatcher.update(100, 100, "click");
    expect(types().filter((t) => t === "pointerdown")).toHaveLength(2);
  });

  it("reaching click from anything but point does not click", () => {
    const { dispatcher, types } = setup();
    dispatcher.update(100, 100, "hover");
    dispatcher.update(100, 100, "click");
    expect(types()).toEqual(["pointermove"]);
    // From a palm or a pinch: only their own release
    dispatcher.update(100, 100, "pan");
    dispatcher.update(100, 100, "click");
    dispatcher.update(100, 100, "click");
    dispatcher.update(100, 100, "pinch");
    dispatcher.update(100, 100, "click");
    dispatcher.update(100, 100, "click");
    expect(types()).toEqual(["pointermove", "pointerdown", "pointerup", "pointerdown", "pointerup"]);
  });

  it("open palm pans with the middle button and releases when it ends", () => {
    const { fired, dispatcher } = setup();
    dispatcher.update(100, 100, "pan");
    dispatcher.update(120, 120, "pan");
    dispatcher.update(120, 120, "hover");
    expect(fired.map(({ type, button, buttons }) => ({ type, button, buttons }))).toEqual([
      { type: "pointerdown", button: 1, buttons: 4 },
      { type: "pointermove", button: -1, buttons: 4 },
      { type: "pointerup", button: 1, buttons: 0 },
    ]);
  });

  it("pause does nothing, and pausing during a pinch releases it", () => {
    const { dispatcher, types } = setup();
    dispatcher.update(100, 100, "pause");
    expect(types()).toEqual([]);
    dispatcher.update(100, 100, "pinch");
    dispatcher.update(130, 100, "pinch");
    dispatcher.update(130, 100, "pause");
    expect(types()).toEqual(["pointerdown", "pointermove", "pointerup"]);
  });

  it("keeps a press through a short tracking loss and releases it after the grace period", () => {
    const { fired, dispatcher, types } = setup();
    dispatcher.update(100, 100, "pinch");
    dispatcher.update(130, 100, "pinch");
    expect(dispatcher.lost(66)).toBe(false);
    expect(dispatcher.isPressed).toBe(true);
    dispatcher.update(140, 100, "pinch"); // hand back: the stroke goes on
    expect(dispatcher.lost(100)).toBe(false);
    expect(dispatcher.lost(100)).toBe(true);
    expect(types()).toEqual(["pointerdown", "pointermove", "pointermove", "pointerup"]);
    // Released where the hand was last seen, not at the screen corner
    expect(fired[3]).toMatchObject({ x: 140, y: 100 });
  });

  it("keeps a hovered button as the target until the cursor is clearly past its edge", () => {
    const swatch = (left: number) => {
      const el = new EventTarget() as unknown as Element;
      const types: string[] = [];
      Object.assign(el, {
        closest: () => el,
        isConnected: true,
        getBoundingClientRect: () => ({ left, right: left + 26, top: 0, bottom: 26 }),
      });
      for (const t of ["pointermove", "pointerdown", "pointerup", "click"]) el.addEventListener(t, () => types.push(t));
      return { el, types };
    };
    // Two 26 px swatches with a 6 px gap: a at 0-26, b at 32-58
    const a = swatch(0);
    const b = swatch(32);
    const elementFromPoint = (x: number) => (x <= 26 ? a.el : x >= 32 ? b.el : null);
    const dispatcher = new AirPointerDispatcher({ doc: { elementFromPoint } });
    dispatcher.update(20, 10, "point");
    dispatcher.update(33, 10, "point"); // jitter 1 px into b: still a
    dispatcher.update(33, 10, "click");
    dispatcher.update(33, 10, "click");
    expect(a.types).toEqual(["pointermove", "pointermove", "pointerdown", "pointerup", "click"]);
    expect(b.types).toEqual([]);
    dispatcher.update(40, 10, "point"); // clearly on b (14 px past a)
    expect(b.types).toEqual(["pointermove"]);
  });

  it("dwell-clicks a button the cursor holds still on", () => {
    const { dispatcher, types } = setup({ clickable: true, dwellThresholdMs: 200 });
    dispatcher.update(200, 200, "hover", 100);
    expect(dispatcher.dwellProgress).toBeCloseTo(0.5, 1);
    dispatcher.update(200, 200, "hover", 120);
    expect(types()).toEqual(["pointermove", "pointermove", "pointerdown", "pointerup", "click"]);
  });
});
