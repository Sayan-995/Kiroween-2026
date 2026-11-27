export interface Landmark {
  readonly x: number;
  readonly y: number;
  readonly z?: number | undefined;
}

export type AirGesture =
  | "idle"
  | "hover"
  | "dwell"
  | "point"
  | "pinch"
  | "two_fingers"
  | "three_fingers"
  | "four_fingers"
  | "drag"
  | "pan"
  | "fist"
  | "rock"
  | "thumbs_up";

export interface AirCursorState {
  readonly x: number;
  readonly y: number;
  readonly targetX: number;
  readonly targetY: number;
  readonly isPointing: boolean; // 1 finger: Index alone -> Click simulation
  readonly isPinched: boolean; // Index + Thumb pinch (Press / Draw / Tap)
  readonly isTwoFingers: boolean; // 2 fingers: Index + Middle -> Hover (no action)
  readonly isThreeFingers: boolean; // 3 fingers: Index + Middle + Ring -> Drag
  readonly isFourFingers: boolean; // 4 fingers: Index+Middle+Ring+Pinky -> Free movement (no action)
  readonly isDragging: boolean; // Active drag state (driven by 3-finger gesture)
  readonly isOpenPalm: boolean; // All 5 fingers extended (Pan Canvas)
  readonly isFist: boolean; // All fingers curled (Color cycle)
  readonly isRockSign: boolean; // Rock sign 🤘 (Clear / Eraser)
  readonly isThumbsUp: boolean; // Thumbs up (Undo)
  readonly pinchDistance: number;
  readonly indexMiddleDistance: number;
  readonly dwellProgress: number; // 0.0 to 1.0 (hover-to-select progress on buttons)
  readonly activeGesture: AirGesture;
  readonly isHandDetected: boolean;
  readonly landmarks: readonly Landmark[] | null;
}

export const LANDMARK_INDEX = {
  WRIST: 0,
  THUMB_CMC: 1,
  THUMB_MCP: 2,
  THUMB_IP: 3,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_DIP: 7,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_DIP: 11,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_DIP: 15,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_DIP: 19,
  PINKY_TIP: 20,
} as const;

export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  // Thumb
  [0, 1], [1, 2], [2, 3], [3, 4],
  // Index
  [0, 5], [5, 6], [6, 7], [7, 8],
  // Middle
  [5, 9], [9, 10], [10, 11], [11, 12],
  // Ring
  [9, 13], [13, 14], [14, 15], [15, 16],
  // Pinky
  [13, 17], [17, 18], [18, 19], [19, 20],
  // Palm base
  [0, 17],
];

/** Clamp a value between min and max. */
export function clamp(val: number, min: number, max: number): number {
  return Math.min(Math.max(val, min), max);
}

/** 2D Euclidean distance between two points. */
export function euclideanDistance(
  a: { x: number; y: number },
  b: { x: number; y: number },
): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

/**
 * Get hand reference scale.
 * Uses Wrist to Middle MCP (palm span) which is rigid and invariant to finger curling or gesture.
 */
export function getHandScale(landmarks: readonly Landmark[]): number {
  const wrist = landmarks[LANDMARK_INDEX.WRIST];
  const middleMcp = landmarks[LANDMARK_INDEX.MIDDLE_MCP];
  if (wrist && middleMcp) {
    const scale = euclideanDistance(wrist, middleMcp);
    if (scale > 0.03) return scale;
  }

  const indexMcp = landmarks[LANDMARK_INDEX.INDEX_MCP];
  const pinkyMcp = landmarks[LANDMARK_INDEX.PINKY_MCP];
  if (indexMcp && pinkyMcp) {
    const scale = euclideanDistance(indexMcp, pinkyMcp);
    if (scale > 0.03) return scale;
  }

  return 0.15;
}

/**
 * Calculates normalized pinch metric between index tip (8) and thumb tip (4).
 */
export function calculateNormalizedPinch(landmarks: readonly Landmark[]): {
  distance: number;
  rawDistance: number;
} {
  const thumbTip = landmarks[LANDMARK_INDEX.THUMB_TIP];
  const indexTip = landmarks[LANDMARK_INDEX.INDEX_TIP];

  if (!thumbTip || !indexTip) {
    return { distance: 1.0, rawDistance: 1.0 };
  }

  const rawDistance = euclideanDistance(thumbTip, indexTip);
  const handScale = getHandScale(landmarks);
  const distance = rawDistance / handScale;

  return { distance, rawDistance };
}

/**
 * Calculates normalized distance between index finger tip (8) and middle finger tip (12).
 * When fingers are held together ("contain index and middle"), distance drops.
 */
export function calculateIndexMiddleDistance(landmarks: readonly Landmark[]): number {
  const indexTip = landmarks[LANDMARK_INDEX.INDEX_TIP];
  const middleTip = landmarks[LANDMARK_INDEX.MIDDLE_TIP];
  if (!indexTip || !middleTip) return 1.0;

  const rawDist = euclideanDistance(indexTip, middleTip);
  const handScale = getHandScale(landmarks);
  return rawDist / handScale;
}

/**
 * Robust calibrated thresholds with hysteresis:
 * Engage when fingers come within 0.24 of palm scale.
 * Release when fingers expand beyond 0.36 of palm scale.
 */
export const DEFAULT_TWO_FINGER_DRAG_ENGAGE = 0.24;
export const DEFAULT_TWO_FINGER_DRAG_RELEASE = 0.36;
export const DEFAULT_PINCH_ENGAGE = 0.24;
export const DEFAULT_PINCH_RELEASE = 0.36;

export function evaluatePinchHysteresis(
  currentDistance: number,
  currentlyPinched: boolean,
  engageThreshold = DEFAULT_PINCH_ENGAGE,
  releaseThreshold = DEFAULT_PINCH_RELEASE,
): boolean {
  if (currentlyPinched) {
    return currentDistance < releaseThreshold;
  }
  return currentDistance < engageThreshold;
}

export function evaluateDragHysteresis(
  indexMiddleDistance: number,
  currentlyDragging: boolean,
  engageThreshold = DEFAULT_TWO_FINGER_DRAG_ENGAGE,
  releaseThreshold = DEFAULT_TWO_FINGER_DRAG_RELEASE,
): boolean {
  if (currentlyDragging) {
    return indexMiddleDistance < releaseThreshold;
  }
  return indexMiddleDistance < engageThreshold;
}

/**
 * Extended finger detection invariant to hand distance and orientation.
 */
export interface ExtendedFingers {
  readonly thumb: boolean;
  readonly index: boolean;
  readonly middle: boolean;
  readonly ring: boolean;
  readonly pinky: boolean;
  readonly extendedCount: number;
}

export function getExtendedFingers(landmarks: readonly Landmark[]): ExtendedFingers {
  const wrist = landmarks[LANDMARK_INDEX.WRIST];
  if (!wrist) {
    return { thumb: false, index: false, middle: false, ring: false, pinky: false, extendedCount: 0 };
  }

  const isExtended = (tipIdx: number, pipIdx: number): boolean => {
    const tip = landmarks[tipIdx];
    const pip = landmarks[pipIdx];
    if (!tip || !pip) return false;
    // Tip further from wrist than PIP joint indicates extended finger
    return euclideanDistance(tip, wrist) > euclideanDistance(pip, wrist) * 1.08;
  };

  const thumbTip = landmarks[LANDMARK_INDEX.THUMB_TIP];
  const thumbMcp = landmarks[LANDMARK_INDEX.THUMB_MCP];
  const pinkyMcp = landmarks[LANDMARK_INDEX.PINKY_MCP];
  const thumb =
    thumbTip && thumbMcp && pinkyMcp
      ? euclideanDistance(thumbTip, pinkyMcp) > euclideanDistance(thumbMcp, pinkyMcp) * 1.15
      : false;

  const index = isExtended(LANDMARK_INDEX.INDEX_TIP, LANDMARK_INDEX.INDEX_PIP);
  const middle = isExtended(LANDMARK_INDEX.MIDDLE_TIP, LANDMARK_INDEX.MIDDLE_PIP);
  const ring = isExtended(LANDMARK_INDEX.RING_TIP, LANDMARK_INDEX.RING_PIP);
  const pinky = isExtended(LANDMARK_INDEX.PINKY_TIP, LANDMARK_INDEX.PINKY_PIP);

  const extendedCount =
    (thumb ? 1 : 0) + (index ? 1 : 0) + (middle ? 1 : 0) + (ring ? 1 : 0) + (pinky ? 1 : 0);

  return { thumb, index, middle, ring, pinky, extendedCount };
}

/**
 * Open Palm gesture: All 5 fingers (including thumb) extended.
 * Used for smooth whiteboard canvas panning.
 * Strictly requires 5 fingers to avoid overlap with 4-finger free movement.
 */
export function isOpenPalmGesture(fingers: ExtendedFingers): boolean {
  return fingers.thumb && fingers.index && fingers.middle && fingers.ring && fingers.pinky;
}

/**
 * Four-finger gesture: Index + Middle + Ring + Pinky extended (thumb not required).
 * No action — lets the hand move freely without triggering anything on screen.
 */
export function isFourFingersGesture(fingers: ExtendedFingers): boolean {
  return (
    fingers.index &&
    fingers.middle &&
    fingers.ring &&
    fingers.pinky &&
    !fingers.thumb
  );
}

/**
 * Three-finger gesture: Index + Middle + Ring extended, Pinky curled.
 * Used for dragging objects / selections.
 */
export function isThreeFingersGesture(fingers: ExtendedFingers): boolean {
  return (
    fingers.index &&
    fingers.middle &&
    fingers.ring &&
    !fingers.pinky
  );
}

/**
 * Two-finger gesture: Index + Middle extended, Ring + Pinky curled (✌️).
 * Used for hover / cursor movement with no click action.
 */
export function isTwoFingersGesture(fingers: ExtendedFingers): boolean {
  return fingers.index && fingers.middle && !fingers.ring && !fingers.pinky;
}

/**
 * One-finger (Point) gesture: Index finger extended alone (middle, ring, pinky curled).
 * Used for click simulation.
 */
export function isPointingGesture(fingers: ExtendedFingers): boolean {
  return fingers.index && !fingers.middle && !fingers.ring && !fingers.pinky;
}

/**
 * Holo-Board Rock Sign gesture: Index and pinky extended, middle and ring curled (🤘).
 * Used for clearing canvas / quick erase.
 */
export function isRockSignGesture(fingers: ExtendedFingers): boolean {
  return fingers.index && fingers.pinky && !fingers.middle && !fingers.ring;
}

/**
 * Fist gesture: All fingers curled into a fist.
 * Used for Holo-Board color cycling and pause.
 */
export function isFistGesture(fingers: ExtendedFingers): boolean {
  return fingers.extendedCount === 0 || (!fingers.index && !fingers.middle && !fingers.ring && !fingers.pinky);
}

/**
 * Thumbs Up gesture: Thumb extended upward while index, middle, ring, and pinky are curled.
 * Used for quick Undo action.
 */
export function isThumbsUpGesture(fingers: ExtendedFingers, landmarks: readonly Landmark[]): boolean {
  if (!fingers.thumb || fingers.index || fingers.middle || fingers.ring || fingers.pinky) {
    return false;
  }
  const thumbTip = landmarks[LANDMARK_INDEX.THUMB_TIP];
  const thumbMcp = landmarks[LANDMARK_INDEX.THUMB_MCP];
  if (!thumbTip || !thumbMcp) return false;
  // Thumb pointing upward (Y axis is inverted in screen space: top is smaller Y)
  return thumbTip.y < thumbMcp.y;
}

/**
 * Anti-twitch tracking point: blends Index TIP (75%) with Index DIP (25%)
 * to eliminate anatomical joint twitching during pinches and presses.
 */
export function getStableCursorPoint(landmarks: readonly Landmark[]): Landmark {
  const indexTip = landmarks[LANDMARK_INDEX.INDEX_TIP];
  const indexDip = landmarks[LANDMARK_INDEX.INDEX_DIP];
  if (!indexTip) return { x: 0.5, y: 0.5 };
  if (!indexDip) return indexTip;

  return {
    x: 0.8 * indexTip.x + 0.2 * indexDip.x,
    y: 0.8 * indexTip.y + 0.2 * indexDip.y,
    ...(indexTip.z !== undefined ? { z: indexTip.z } : {}),
  };
}

/**
 * Maps normalized camera coordinates (0.0 to 1.0) to screen pixel coordinates.
 * Includes horizontal mirroring (for user intuition) and active margin calibration.
 */
export interface ScreenMappingOptions {
  readonly windowWidth: number;
  readonly windowHeight: number;
  /** Inward margin (default: 0.12 for 12% active padding) */
  readonly margin?: number;
}

export function mapLandmarkToScreen(
  landmark: Landmark,
  options: ScreenMappingOptions,
): { targetX: number; targetY: number } {
  const margin = options.margin ?? 0.12;
  const span = Math.max(0.1, 1 - 2 * margin);

  // Mirror horizontally so moving hand to user's right moves cursor right
  const mirroredX = 1 - landmark.x;
  const clampedX = clamp((mirroredX - margin) / span, 0, 1);
  const clampedY = clamp((landmark.y - margin) / span, 0, 1);

  return {
    targetX: clampedX * options.windowWidth,
    targetY: clampedY * options.windowHeight,
  };
}

// -----------------------------------------------------------------------------
// Smoothing & Stabilization: EMA and 1-Euro Filter
// -----------------------------------------------------------------------------

/**
 * Standard Exponential Moving Average (EMA).
 */
export function applyEma(prev: number, target: number, alpha: number): number {
  return prev + alpha * (target - prev);
}

/**
 * Velocity-adaptive EMA: applies high smoothing when still, and low smoothing when fast.
 */
export function applyAdaptiveEma(
  prev: number,
  target: number,
  minAlpha = 0.2,
  maxAlpha = 0.8,
  speedThreshold = 20,
): number {
  const dist = Math.abs(target - prev);
  const speedRatio = clamp(dist / speedThreshold, 0, 1);
  const alpha = minAlpha + speedRatio * (maxAlpha - minAlpha);
  return applyEma(prev, target, alpha);
}

class LowPassFilter {
  private y: number | null = null;
  private s: number | null = null;

  public filter(val: number, alpha: number): number {
    if (this.y === null || this.s === null) {
      this.s = val;
      this.y = val;
      return val;
    }
    this.s = alpha * val + (1 - alpha) * this.s;
    this.y = val;
    return this.s;
  }

  public get last(): number | null {
    return this.s;
  }

  public reset(): void {
    this.y = null;
    this.s = null;
  }
}

/**
 * 1-Euro Filter:
 * Specifically engineered for noisy human input tracking (Casiez et al., CHI 2012).
 * Provides high damping at low speeds to eliminate jitter, and low damping at high
 * speeds to eliminate tracking lag.
 */
export class OneEuroFilter {
  private minCutoff: number; // Hz (e.g. 0.6)
  private beta: number;      // Speed coefficient (e.g. 0.01)
  private dCutoff: number;   // Cutoff frequency for derivative (1.0 Hz)
  private xFilter = new LowPassFilter();
  private dxFilter = new LowPassFilter();

  constructor(minCutoff = 0.6, beta = 0.01, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  private calculateAlpha(rate: number, cutoff: number): number {
    const tau = 1.0 / (2 * Math.PI * cutoff);
    const te = 1.0 / rate;
    return 1.0 / (1.0 + tau / te);
  }

  public filter(val: number, dtSeconds: number): number {
    const rate = dtSeconds > 0 ? 1.0 / dtSeconds : 30;
    const prevX = this.xFilter.last;

    // Estimate derivative (velocity)
    const dx = prevX !== null ? (val - prevX) * rate : 0;
    const edx = this.dxFilter.filter(dx, this.calculateAlpha(rate, this.dCutoff));

    // Dynamic cutoff frequency based on velocity
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.xFilter.filter(val, this.calculateAlpha(rate, cutoff));
  }

  public reset(): void {
    this.xFilter.reset();
    this.dxFilter.reset();
  }
}

/**
 * Stabilizes 2D screen coordinates with 1-Euro Filter, a micro-tremor deadband,
 * and pinch-anchor freeze to eliminate clicking jitter.
 */
export class CursorStabilizer {
  private filterX = new OneEuroFilter(0.6, 0.01, 1.0);
  private filterY = new OneEuroFilter(0.6, 0.01, 1.0);
  private lastX: number | null = null;
  private lastY: number | null = null;
  private deadbandPx: number;

  // Pinch anchor state: freezes small displacement on pinch contact
  private pinchAnchor: { x: number; y: number } | null = null;
  private pinchTimeMs = 0;

  constructor(deadbandPx = 3.5) {
    this.deadbandPx = deadbandPx;
  }

  public filter(
    targetX: number,
    targetY: number,
    dtSeconds = 0.033,
    isPinched = false,
  ): { x: number; y: number } {
    if (this.lastX === null || this.lastY === null) {
      this.lastX = targetX;
      this.lastY = targetY;
      return { x: targetX, y: targetY };
    }

    // 1. Pinch Anchor Stabilization:
    // When pinching starts, freeze cursor to initial contact point for up to 90ms
    // or until the user moves more than 10px (intentional stroke).
    if (isPinched) {
      if (!this.pinchAnchor) {
        this.pinchAnchor = { x: this.lastX, y: this.lastY };
        this.pinchTimeMs = 0;
        return { x: this.pinchAnchor.x, y: this.pinchAnchor.y };
      } else {
        this.pinchTimeMs += dtSeconds * 1000;
        const distFromAnchor = Math.hypot(
          targetX - this.pinchAnchor.x,
          targetY - this.pinchAnchor.y,
        );
        if (this.pinchTimeMs < 90 && distFromAnchor < 10) {
          return { x: this.pinchAnchor.x, y: this.pinchAnchor.y };
        }
      }
    } else {
      this.pinchAnchor = null;
      this.pinchTimeMs = 0;
    }

    // 2. Deadband check: if movement is micro-tremor, damp heavily
    const delta = Math.hypot(targetX - this.lastX, targetY - this.lastY);
    let effectiveTargetX = targetX;
    let effectiveTargetY = targetY;

    if (delta < this.deadbandPx) {
      effectiveTargetX = this.lastX + (targetX - this.lastX) * 0.1;
      effectiveTargetY = this.lastY + (targetY - this.lastY) * 0.1;
    }

    const smoothX = this.filterX.filter(effectiveTargetX, dtSeconds);
    const smoothY = this.filterY.filter(effectiveTargetY, dtSeconds);

    this.lastX = smoothX;
    this.lastY = smoothY;
    return { x: smoothX, y: smoothY };
  }

  public reset(): void {
    this.filterX.reset();
    this.filterY.reset();
    this.lastX = null;
    this.lastY = null;
    this.pinchAnchor = null;
    this.pinchTimeMs = 0;
  }
}

/**
 * Converts an array of points into a smooth SVG path with quadratic beziers.
 */
export function pointsToSvgPath(
  points: ReadonlyArray<{ readonly x: number; readonly y: number }>,
  offsetX = 0,
  offsetY = 0,
): string {
  if (points.length === 0) return "";
  if (points.length === 1) {
    const p = points[0]!;
    return `M ${offsetX + p.x} ${offsetY + p.y} l 0.1 0.1`;
  }

  let d = `M ${offsetX + points[0]!.x} ${offsetY + points[0]!.y}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const midX = (prev.x + curr.x) / 2;
    const midY = (prev.y + curr.y) / 2;
    d += ` Q ${offsetX + prev.x} ${offsetY + prev.y}, ${offsetX + midX} ${offsetY + midY}`;
  }
  const last = points[points.length - 1]!;
  d += ` L ${offsetX + last.x} ${offsetY + last.y}`;
  return d;
}
