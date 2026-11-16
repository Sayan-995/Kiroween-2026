import type { PrimitiveShape, Shape } from '../data/geometry/index.js';
import type { FootprintQuery, FootprintRecord } from '../data/footprint/footprint-query.js';
import type { Layout } from '../data/layout/types.js';

const MM_PER_M = 1000;
const CIRCLE_SEGMENTS = 32;

/** Flat list of line segments: x0, z0, x1, z1 for every segment, in metres. */
export type SegmentList = readonly number[];

export interface OverlaySegments {
  /** Blocking footprints from Footprint_Query. */
  readonly blocking: SegmentList;
  /** Hiding footprints from Footprint_Query. */
  readonly hiding: SegmentList;
  /** Zone shapes from the Layout header. */
  readonly zones: SegmentList;
}

function pushLoop(out: number[], points: readonly (readonly [number, number])[]): void {
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (a === undefined || b === undefined) continue;
    out.push(a[0], a[1], b[0], b[1]);
  }
}

function primitiveLoop(shape: PrimitiveShape): readonly (readonly [number, number])[] {
  if (shape.type === 'circle') {
    const points: [number, number][] = [];
    for (let i = 0; i < CIRCLE_SEGMENTS; i += 1) {
      const t = (i / CIRCLE_SEGMENTS) * Math.PI * 2;
      points.push([(shape.cx + shape.r * Math.cos(t)) / MM_PER_M, (shape.cz + shape.r * Math.sin(t)) / MM_PER_M]);
    }
    return points;
  }
  const yaw = (shape.yawDeg * Math.PI) / 180;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const corner = (sx: number, sz: number): [number, number] => {
    const lx = sx * shape.halfW;
    const lz = sz * shape.halfD;
    return [(shape.cx + lx * c - lz * s) / MM_PER_M, (shape.cz + lx * s + lz * c) / MM_PER_M];
  };
  return [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
}

/** Outline of a shape as flat line segments in metres. */
export function shapeSegments(shape: Shape): SegmentList {
  const out: number[] = [];
  const parts = shape.type === 'compound' ? shape.parts : [shape];
  for (const part of parts) pushLoop(out, primitiveLoop(part));
  return out;
}

function recordsSegments(records: readonly FootprintRecord[]): SegmentList {
  const out: number[] = [];
  for (const r of records) out.push(...shapeSegments(r.shape));
  return out;
}

/**
 * Outlines for the debug overlay. Blocking and hiding outlines come from the Footprint_Query,
 * zone outlines from the Layout header.
 */
export function collectOverlay(layout: Layout, query: FootprintQuery): OverlaySegments {
  const blocking: FootprintRecord[] = [];
  const kinds = new Set(layout.placements.filter((p) => p.footprint !== undefined).map((p) => p.kind));
  for (const kind of [...kinds].sort()) {
    const found = query.byKind(kind);
    if (found.ok) blocking.push(...found.value);
  }
  const hiding = query.byKind('hiding');
  const zones: number[] = [];
  for (const zone of layout.header.zones) zones.push(...shapeSegments(zone.shape));
  return {
    blocking: recordsSegments(blocking),
    hiding: hiding.ok ? recordsSegments(hiding.value) : [],
    zones,
  };
}
