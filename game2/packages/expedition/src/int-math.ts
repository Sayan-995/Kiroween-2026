import type { Cm3, RuleInt } from '@game2/contracts';
import { isRuleInt } from '@game2/contracts';

function ruleInt(value: number): RuleInt {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`Expected a safe integer, received ${value}`);
  }
  return value as RuleInt;
}

export function cmFromMetres(metres: number): RuleInt {
  return ruleInt(Math.sign(metres) * Math.round((Math.abs(metres) + Number.EPSILON) * 100));
}

export function mradFromRadians(radians: number): RuleInt {
  return ruleInt(Math.sign(radians) * Math.round((Math.abs(radians) + Number.EPSILON) * 1000));
}

export function clamp(value: RuleInt, minimum: RuleInt, maximum: RuleInt): RuleInt {
  if (minimum > maximum) {
    throw new Error('Clamp minimum must not exceed maximum');
  }
  return value < minimum ? minimum : value > maximum ? maximum : value;
}

export function distSq(left: Cm3, right: Cm3): RuleInt {
  const x = BigInt(left.x) - BigInt(right.x);
  const y = BigInt(left.y) - BigInt(right.y);
  const z = BigInt(left.z) - BigInt(right.z);
  const result = x * x + y * y + z * z;
  if (result > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error('Squared distance exceeds RuleInt range');
  }
  return ruleInt(Number(result));
}

export type PolygonPoint = readonly [RuleInt, RuleInt];

function onSegment(point: PolygonPoint, start: PolygonPoint, end: PolygonPoint): boolean {
  const cross = (BigInt(end[0]) - BigInt(start[0])) * (BigInt(point[1]) - BigInt(start[1])) -
    (BigInt(end[1]) - BigInt(start[1])) * (BigInt(point[0]) - BigInt(start[0]));
  return cross === 0n && point[0] >= Math.min(start[0], end[0]) && point[0] <= Math.max(start[0], end[0]) && point[1] >= Math.min(start[1], end[1]) && point[1] <= Math.max(start[1], end[1]);
}

export function pointInPolygon(point: PolygonPoint, polygon: readonly PolygonPoint[]): boolean {
  let inside = false;
  for (let index = 0; index < polygon.length; index += 1) {
    const start = polygon[index];
    const end = polygon[(index + 1) % polygon.length];
    if (start === undefined || end === undefined) {
      return false;
    }
    if (onSegment(point, start, end)) {
      return true;
    }
    const crosses = (start[1] > point[1]) !== (end[1] > point[1]);
    if (crosses) {
      const cross = (BigInt(end[0]) - BigInt(start[0])) * (BigInt(point[1]) - BigInt(start[1])) -
        (BigInt(end[1]) - BigInt(start[1])) * (BigInt(point[0]) - BigInt(start[0]));
      if ((end[1] > start[1] && cross > 0n) || (end[1] < start[1] && cross < 0n)) {
        inside = !inside;
      }
    }
  }
  return inside;
}

export function findNonRuleInt(value: unknown, path = 'payload'): string | null {
  if (typeof value === 'number') {
    return isRuleInt(value) ? null : path;
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const invalid = findNonRuleInt(value[index], `${path}[${index}]`);
      if (invalid !== null) return invalid;
    }
  } else if (value !== null && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      const invalid = findNonRuleInt(child, `${path}.${key}`);
      if (invalid !== null) return invalid;
    }
  }
  return null;
}

export function assertRuleInts(value: unknown, path = 'payload'): void {
  const invalid = findNonRuleInt(value, path);
  if (invalid !== null) throw new Error(`Non-integer number at ${invalid}`);
}
