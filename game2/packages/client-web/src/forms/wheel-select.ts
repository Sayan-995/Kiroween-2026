/** Where a pointer vector falls on a wheel of `count` equal segments. Segment 0 is at the top, the others follow clockwise. */
export interface WheelPoint {
  readonly x: number;
  /** Screen direction: positive goes down. */
  readonly y: number;
}

/**
 * The segment under a pointer that moved by `point` from the middle of the wheel, or undefined while it is still inside the
 * `deadZone` around the middle (the choice stays as it was) or when the wheel has no segments.
 */
export function wheelSegmentAt(point: WheelPoint, count: number, deadZone: number): number | undefined {
  if (count <= 0 || Math.hypot(point.x, point.y) < deadZone) return undefined;
  const step = (Math.PI * 2) / count;
  // 0 points up and grows clockwise on the screen.
  const angle = (Math.atan2(point.x, -point.y) + Math.PI * 2) % (Math.PI * 2);
  return Math.round(angle / step) % count;
}

/** The middle of segment `index` as a point on a circle of `radius` around the middle of the wheel. */
export function wheelSegmentCentre(index: number, count: number, radius: number): WheelPoint {
  const angle = (index * Math.PI * 2) / count;
  return { x: Math.sin(angle) * radius, y: -Math.cos(angle) * radius };
}

/** Keeps `point` inside the circle of `radius`, so the pointer cannot wander away from the wheel. */
export function limitToRadius(point: WheelPoint, radius: number): WheelPoint {
  const length = Math.hypot(point.x, point.y);
  if (length <= radius || length === 0) return point;
  const scale = radius / length;
  return { x: point.x * scale, y: point.y * scale };
}
