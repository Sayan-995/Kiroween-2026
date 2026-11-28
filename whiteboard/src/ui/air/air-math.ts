export interface Landmark {
  readonly x: number;
  readonly y: number;
  readonly z?: number | undefined;
}

/**
 * What the hand is doing, as Air Mode reads it:
 * hover and aim (index up, thumb up) move the cursor; trigger (thumb dropped onto the side of the index) clicks when
 * it follows aim; pinch presses (draw, drag); pan moves the canvas; pause freezes everything.
 */
export type HandPose = "hover" | "aim" | "trigger" | "pinch" | "pan" | "pause";

export interface AirCursorState {
  readonly x: number;
  readonly y: number;
  readonly pose: HandPose;
  /** A pinch press is down on the page. */
  readonly isPressed: boolean;
  readonly pinchDistance: number;
  /** Thumb tip to the side of the index finger, as a fraction of the palm span. */
  readonly thumbDistance: number;
  readonly dwellProgress: number; // 0.0 to 1.0 (hover-to-select progress on buttons)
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

/** Distance including MediaPipe's relative depth (z), so fingers apart in depth do not read as touching. */
function distance3d(a: Landmark, b: Landmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0));
}

/**
 * Get hand reference scale.
 * Uses Wrist to Middle MCP (palm span) which is rigid and invariant to finger curling or gesture.
 */
export function getHandScale(landmarks: readonly Landmark[]): number {
  const wrist = landmarks[LANDMARK_INDEX.WRIST];
  const middleMcp = landmarks[LANDMARK_INDEX.MIDDLE_MCP];
  if (wrist && middleMcp) {
    const scale = distance3d(wrist, middleMcp);
    if (scale > 0.03) return scale;
  }

  const indexMcp = landmarks[LANDMARK_INDEX.INDEX_MCP];
  const pinkyMcp = landmarks[LANDMARK_INDEX.PINKY_MCP];
  if (indexMcp && pinkyMcp) {
    const scale = distance3d(indexMcp, pinkyMcp);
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

  const rawDistance = distance3d(thumbTip, indexTip);
  const handScale = getHandScale(landmarks);
  const distance = rawDistance / handScale;

  return { distance, rawDistance };
}

/**
 * Pinch thresholds with hysteresis, as fractions of the palm span:
 * engage when the tips come within 0.24, release when they part beyond 0.36.
 */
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

/** Distance from p to the segment a-b, including depth. */
function distanceToSegment3d(p: Landmark, a: Landmark, b: Landmark): number {
  const ab = [b.x - a.x, b.y - a.y, (b.z ?? 0) - (a.z ?? 0)] as const;
  const ap = [p.x - a.x, p.y - a.y, (p.z ?? 0) - (a.z ?? 0)] as const;
  const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2;
  const t = l2 === 0 ? 0 : clamp((ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2, 0, 1);
  return Math.hypot(ap[0] - t * ab[0], ap[1] - t * ab[1], ap[2] - t * ab[2]);
}

/**
 * Thumb trigger metric: thumb tip to the side of the index finger (knuckle to middle joint), as a fraction of the
 * palm span. Small when the thumb rests on the index, large when it is raised as in a finger gun.
 */
export function calculateThumbToIndexSide(landmarks: readonly Landmark[]): number {
  const thumbTip = landmarks[LANDMARK_INDEX.THUMB_TIP];
  const indexMcp = landmarks[LANDMARK_INDEX.INDEX_MCP];
  const indexPip = landmarks[LANDMARK_INDEX.INDEX_PIP];
  if (!thumbTip || !indexMcp || !indexPip) return 1.0;
  return distanceToSegment3d(thumbTip, indexMcp, indexPip) / getHandScale(landmarks);
}

/**
 * Thumb trigger thresholds with hysteresis: the thumb is down below 0.25 of the palm span and up again beyond 0.45.
 * shortcut: first guesses, not measured on real webcams; tune them with the live "Thumb" readout in the Air Mode panel.
 */
export const DEFAULT_TRIGGER_ENGAGE = 0.25;
export const DEFAULT_TRIGGER_RELEASE = 0.45;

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

/** Open Palm gesture: all 5 fingers (including thumb) extended. Pans the canvas. */
export function isOpenPalmGesture(fingers: ExtendedFingers): boolean {
  return fingers.thumb && fingers.index && fingers.middle && fingers.ring && fingers.pinky;
}

/**
 * Fist: every fingertip is pulled back inside its knuckle (tip nearer the wrist than the knuckle, with a 10% margin).
 * A pinch keeps the index tip well past its knuckle, so the two are not confused.
 */
export function isFistGesture(landmarks: readonly Landmark[]): boolean {
  const wrist = landmarks[LANDMARK_INDEX.WRIST];
  if (!wrist) return false;
  const fingers = [
    [LANDMARK_INDEX.INDEX_TIP, LANDMARK_INDEX.INDEX_MCP],
    [LANDMARK_INDEX.MIDDLE_TIP, LANDMARK_INDEX.MIDDLE_MCP],
    [LANDMARK_INDEX.RING_TIP, LANDMARK_INDEX.RING_MCP],
    [LANDMARK_INDEX.PINKY_TIP, LANDMARK_INDEX.PINKY_MCP],
  ] as const;
  return fingers.every(([tipIdx, mcpIdx]) => {
    const tip = landmarks[tipIdx];
    const mcp = landmarks[mcpIdx];
    return tip !== undefined && mcp !== undefined && distance3d(tip, wrist) < distance3d(mcp, wrist) * 1.1;
  });
}

/**
 * Reads one frame's pose; `previous` is the last frame's raw pose, for the pinch and thumb hysteresis.
 * Order matters: a fist can bring thumb and index close, so it is checked before the pinch, and a pinch (thumb on the
 * index tip) before the trigger (thumb on the index side). Anything that is not clearly a gesture is hover.
 */
export function classifyPose(
  landmarks: readonly Landmark[],
  previous: HandPose,
): { pose: HandPose; pinchDistance: number; thumbDistance: number } {
  const { distance: pinchDistance } = calculateNormalizedPinch(landmarks);
  const thumbDistance = calculateThumbToIndexSide(landmarks);
  const read = (pose: HandPose) => ({ pose, pinchDistance, thumbDistance });
  if (isFistGesture(landmarks)) return read("pause");
  if (evaluatePinchHysteresis(pinchDistance, previous === "pinch")) return read("pinch");
  const fingers = getExtendedFingers(landmarks);
  if (isOpenPalmGesture(fingers)) return read("pan");
  if (fingers.index) {
    if (thumbDistance < DEFAULT_TRIGGER_ENGAGE || (previous === "trigger" && thumbDistance < DEFAULT_TRIGGER_RELEASE)) {
      return read("trigger");
    }
    if (thumbDistance > DEFAULT_TRIGGER_RELEASE || previous === "aim") return read("aim");
  }
  return read("hover");
}

/**
 * Frames (at ~30 fps) a new pose must hold before it takes over. Pan waits longer as a relaxed hand can look open;
 * aim waits a little, so a thumb passing through "up" (as when a pinch opens) does not arm a click.
 */
export const POSE_CONFIRM_FRAMES: Readonly<Record<HandPose, number>> = {
  hover: 2,
  aim: 4,
  trigger: 2,
  pinch: 2,
  pan: 6,
  pause: 3,
};

/** Switches pose only after the new pose holds for its confirm frames, so a one-frame misread changes nothing. */
export class PoseFilter {
  private stable: HandPose = "hover";
  private candidate: HandPose | null = null;
  private count = 0;
  private readonly confirmFrames: Readonly<Record<HandPose, number>>;

  constructor(confirmFrames = POSE_CONFIRM_FRAMES) {
    this.confirmFrames = confirmFrames;
  }

  /** `settling` is true while a different pose is being confirmed; the cursor should hold still meanwhile. */
  public update(raw: HandPose): { pose: HandPose; settling: boolean } {
    if (raw === this.stable) {
      this.candidate = null;
      this.count = 0;
      return { pose: this.stable, settling: false };
    }
    if (raw !== this.candidate) {
      this.candidate = raw;
      this.count = 0;
    }
    this.count++;
    if (this.count >= this.confirmFrames[raw]) {
      this.stable = raw;
      this.candidate = null;
      this.count = 0;
      return { pose: raw, settling: false };
    }
    return { pose: this.stable, settling: true };
  }

  public reset(): void {
    this.stable = "hover";
    this.candidate = null;
    this.count = 0;
  }
}

/**
 * Cursor point: the index finger's middle joint. Dropping the thumb for a click does not move it, and it moves far
 * less than the fingertip as the index bends into a pinch, so neither gesture pulls the aim.
 */
export function getCursorPoint(landmarks: readonly Landmark[]): Landmark {
  return landmarks[LANDMARK_INDEX.INDEX_PIP] ?? landmarks[LANDMARK_INDEX.INDEX_TIP] ?? { x: 0.5, y: 0.5 };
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
  /** Camera frame width / height (default 4:3). */
  readonly cameraAspect?: number;
}

export function mapLandmarkToScreen(
  landmark: Landmark,
  options: ScreenMappingOptions,
): { targetX: number; targetY: number } {
  const margin = options.margin ?? 0.12;
  const span = Math.max(0.1, 1 - 2 * margin);
  const cameraAspect = options.cameraAspect ?? 4 / 3;
  const screenAspect = options.windowHeight > 0 ? options.windowWidth / options.windowHeight : cameraAspect;

  // The active camera region takes the screen's shape, so a hand movement moves the cursor equally on both axes.
  let spanX = span;
  let spanY = (span * cameraAspect) / screenAspect;
  if (spanY > span) {
    spanY = span;
    spanX = (span * screenAspect) / cameraAspect;
  }

  // Mirror horizontally so moving hand to user's right moves cursor right
  const mirroredX = 1 - landmark.x;
  const clampedX = clamp((mirroredX - (1 - spanX) / 2) / spanX, 0, 1);
  const clampedY = clamp((landmark.y - (1 - spanY) / 2) / spanY, 0, 1);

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
 * Smooths screen coordinates with a 1-Euro filter per axis. Tuned lighter than the filter's defaults so slow,
 * careful strokes follow the hand instead of creeping and then jumping.
 * shortcut: cutoff and beta are first guesses, not measured on real webcams; tune them if strokes still lag or jitter.
 */
export class CursorStabilizer {
  private filterX: OneEuroFilter;
  private filterY: OneEuroFilter;

  constructor(minCutoff = 1.2, beta = 0.015) {
    this.filterX = new OneEuroFilter(minCutoff, beta, 1.0);
    this.filterY = new OneEuroFilter(minCutoff, beta, 1.0);
  }

  public filter(targetX: number, targetY: number, dtSeconds = 0.033): { x: number; y: number } {
    return { x: this.filterX.filter(targetX, dtSeconds), y: this.filterY.filter(targetY, dtSeconds) };
  }

  public reset(): void {
    this.filterX.reset();
    this.filterY.reset();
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
