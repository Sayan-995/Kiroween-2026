import type { ResolvedArena } from "../../config/resolve.js";
import type { PathDef, PointMm, ZoneDef } from "../../layout/types.js";

export type { ResolvedArena };

/** One wall segment a shape wants placed. Lengths are whole millimetres. */
export interface WallSegmentPlan {
  readonly centerMm: PointMm;
  readonly lengthMm: number;
  readonly thicknessMm: number;
  readonly heightMm: number;
  readonly yawDeg: number;
}

/** Input to a wall shape: where the formation sits and which segment sizes the theme offers. */
export interface WallShapeContext {
  readonly arena: ResolvedArena;
  readonly originMm: PointMm;
  readonly yawDeg: number;
  readonly segmentCount: number;
  readonly segmentLengthsMm: readonly number[];
  readonly thicknessMm: number;
  readonly heightMm: number;
}

export interface WallShapeStrategy {
  readonly id: string;
  readonly minSegments: number;
  readonly maxSegments: number;
  build(ctx: WallShapeContext): readonly WallSegmentPlan[];
}

export interface WallShapeRegistry {
  get(id: string): WallShapeStrategy | undefined;
  ids(): readonly string[];
}

export interface ZoneLayoutResult {
  readonly zones: readonly ZoneDef[];
  readonly pathways: readonly PathDef[];
  readonly crossLinks: readonly PathDef[];
}

export interface ZoneLayoutStrategy {
  readonly id: string;
  build(arena: ResolvedArena): ZoneLayoutResult;
}

export interface ZoneLayoutRegistry {
  get(id: string): ZoneLayoutStrategy | undefined;
  ids(): readonly string[];
}

export class DuplicateStrategyIdError extends Error {
  readonly registry: "wall-shape" | "zone-layout";
  readonly strategyId: string;

  constructor(registry: "wall-shape" | "zone-layout", strategyId: string) {
    super(`duplicate ${registry} strategy id: ${strategyId}`);
    this.name = "DuplicateStrategyIdError";
    this.registry = registry;
    this.strategyId = strategyId;
  }
}

function freezeById<T extends { readonly id: string }>(
  kind: "wall-shape" | "zone-layout",
  strategies: readonly T[],
): { get(id: string): T | undefined; ids(): readonly string[] } {
  const byId = new Map<string, T>();
  for (const strategy of strategies) {
    if (byId.has(strategy.id)) throw new DuplicateStrategyIdError(kind, strategy.id);
    byId.set(strategy.id, strategy);
  }
  const sortedIds = Object.freeze([...byId.keys()].sort());
  return Object.freeze({
    get: (id: string): T | undefined => byId.get(id),
    ids: (): readonly string[] => sortedIds,
  });
}

export function createWallShapeRegistry(strategies: readonly WallShapeStrategy[]): WallShapeRegistry {
  return freezeById("wall-shape", strategies);
}

export function createZoneLayoutRegistry(strategies: readonly ZoneLayoutStrategy[]): ZoneLayoutRegistry {
  return freezeById("zone-layout", strategies);
}
