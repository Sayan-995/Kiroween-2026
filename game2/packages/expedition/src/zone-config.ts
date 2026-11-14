import type { Result, RuleInt, ZoneConfig } from '@game2/contracts';
import { err, ok } from '@game2/contracts';
import { z } from 'zod';
import { pointInPolygon, type PolygonPoint } from './int-math.js';
import { sha256Bytes } from './state-hash.js';

const ruleIntSchema = z.number().int().safe();
const pointSchema = z.tuple([ruleIntSchema, ruleIntSchema]);
const poiSchema = z.object({ id: z.string().min(1), at: z.tuple([ruleIntSchema, ruleIntSchema, ruleIntSchema]), elevated: z.boolean().optional() });
const zoneSchema = z.object({ id: z.string().min(1), name: z.string().min(1), polygon: z.array(pointSchema).min(3).max(64), points: z.array(poiSchema) });
const configSchema = z.object({ formatVersion: z.literal(1), zones: z.array(zoneSchema).min(6) });

export interface ZoneConfigError { readonly message: string; }

function orientation(a: PolygonPoint, b: PolygonPoint, c: PolygonPoint): bigint {
  return (BigInt(b[0]) - BigInt(a[0])) * (BigInt(c[1]) - BigInt(a[1])) - (BigInt(b[1]) - BigInt(a[1])) * (BigInt(c[0]) - BigInt(a[0]));
}

function rangesOverlap(a: RuleInt, b: RuleInt, c: RuleInt, d: RuleInt): boolean {
  return Math.max(Math.min(a, b), Math.min(c, d)) <= Math.min(Math.max(a, b), Math.max(c, d));
}

function segmentsIntersect(a: PolygonPoint, b: PolygonPoint, c: PolygonPoint, d: PolygonPoint): boolean {
  const first = orientation(a, b, c);
  const second = orientation(a, b, d);
  const third = orientation(c, d, a);
  const fourth = orientation(c, d, b);
  if (first === 0n || second === 0n || third === 0n || fourth === 0n) {
    return rangesOverlap(a[0], b[0], c[0], d[0]) && rangesOverlap(a[1], b[1], c[1], d[1]);
  }
  return (first > 0n) !== (second > 0n) && (third > 0n) !== (fourth > 0n);
}

function hasCrossing(polygon: readonly PolygonPoint[]): boolean {
  for (let left = 0; left < polygon.length; left += 1) {
    const leftEnd = (left + 1) % polygon.length;
    const a = polygon[left];
    const b = polygon[leftEnd];
    if (a === undefined || b === undefined) return true;
    for (let right = left + 1; right < polygon.length; right += 1) {
      const rightEnd = (right + 1) % polygon.length;
      if (left === right || leftEnd === right || rightEnd === left) continue;
      const c = polygon[right];
      const d = polygon[rightEnd];
      if (c !== undefined && d !== undefined && segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

function polygonsOverlap(left: readonly PolygonPoint[], right: readonly PolygonPoint[]): boolean {
  if (left.some((point) => pointInPolygon(point, right)) || right.some((point) => pointInPolygon(point, left))) return true;
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = left[(index + 1) % left.length];
    if (a === undefined || b === undefined) continue;
    for (let other = 0; other < right.length; other += 1) {
      const c = right[other];
      const d = right[(other + 1) % right.length];
      if (c !== undefined && d !== undefined && segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

export function validateZoneConfig(input: unknown): Result<ZoneConfig, ZoneConfigError> {
  const parsed = configSchema.safeParse(input);
  if (!parsed.success) return err({ message: `Zone config ${parsed.error.issues[0]?.path.join('.') ?? 'value'} is invalid` });
  const ids = new Set<string>();
  for (const zone of parsed.data.zones) {
    if (ids.has(zone.id)) return err({ message: `Duplicate zone id ${zone.id}` });
    ids.add(zone.id);
    const points = zone.polygon as unknown as readonly PolygonPoint[];
    if (hasCrossing(points)) return err({ message: `Zone ${zone.id} polygon is not simple` });
    const poiIds = new Set<string>();
    for (const poi of zone.points) {
      if (poiIds.has(poi.id)) return err({ message: `Zone ${zone.id} has duplicate point ${poi.id}` });
      poiIds.add(poi.id);
      if (!pointInPolygon([poi.at[0] as RuleInt, poi.at[2] as RuleInt], points)) return err({ message: `Point ${zone.id}/${poi.id} lies outside its zone` });
    }
  }
  for (let left = 0; left < parsed.data.zones.length; left += 1) {
    for (let right = left + 1; right < parsed.data.zones.length; right += 1) {
      const first = parsed.data.zones[left];
      const second = parsed.data.zones[right];
      if (first !== undefined && second !== undefined && polygonsOverlap(first.polygon as unknown as readonly PolygonPoint[], second.polygon as unknown as readonly PolygonPoint[])) return err({ message: `Zones ${first.id} and ${second.id} overlap` });
    }
  }
  const cove = parsed.data.zones.find((zone) => zone.id === 'shipwreck-cove');
  if (cove === undefined || !cove.points.some((point) => point.id === 'spawn') || !cove.points.some((point) => point.id === 'camp')) return err({ message: 'shipwreck-cove requires spawn and camp points' });
  return ok(parsed.data as unknown as ZoneConfig);
}

export function zoneConfigSha256(bytes: Uint8Array): string {
  return sha256Bytes(bytes);
}
