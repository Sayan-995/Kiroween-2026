import type { Mm, Shape } from "../geometry/index.js";

export type Kind =
  | "ground"
  | "boundary"
  | "wall"
  | "obstacle"
  | "bush"
  | "tree"
  | "rock"
  | "plant"
  | "barrel"
  | "crate"
  | "decoration";

export type ZoneName = "center" | "pathway" | "bush_cluster" | "wall_formation" | "spawn_edge";

export type Side = "north" | "south" | "east" | "west";

export const KINDS: readonly Kind[] = Object.freeze([
  "ground",
  "boundary",
  "wall",
  "obstacle",
  "bush",
  "tree",
  "rock",
  "plant",
  "barrel",
  "crate",
  "decoration",
]);

export const ZONE_NAMES: readonly ZoneName[] = Object.freeze([
  "center",
  "pathway",
  "bush_cluster",
  "wall_formation",
  "spawn_edge",
]);

export const SIDES: readonly Side[] = Object.freeze(["north", "south", "east", "west"]);

export const LAYOUT_FORMAT_VERSION = 1 as const;
export const COORDINATE_CONVENTION = "x-east,z-south,y-up,metres" as const;

/*
 * In-memory Layout. Every length (sizes, positions, footprints, widths) is an
 * integer number of millimetres (`Mm`). The JSON form stores metres with at
 * most three fractional digits; the parser and the printer convert exactly.
 * Yaw is in degrees, scale and tintRange are unitless.
 */
export interface PointMm {
  readonly x: Mm;
  readonly z: Mm;
}

export interface PathDef {
  readonly id: string;
  readonly points: readonly PointMm[];
  readonly width: Mm;
  readonly side?: Side;
}

export interface ZoneDef {
  readonly name: ZoneName;
  readonly id: string;
  readonly shape: Shape;
}

export interface HidingArea {
  readonly id: string;
  readonly cluster: string;
  readonly footprint: Shape;
}

export interface Placement {
  readonly id: string;
  readonly kind: Kind;
  readonly asset: string;
  readonly position: { readonly x: Mm; readonly y: Mm; readonly z: Mm };
  readonly yaw: number;
  readonly scale: number;
  readonly group?: string;
  readonly zone?: ZoneName;
  readonly footprint?: Shape;
}

export interface LayoutHeader {
  readonly formatVersion: typeof LAYOUT_FORMAT_VERSION;
  readonly arenaSize: { readonly width: Mm; readonly depth: Mm };
  /** ArenaConfig id and hash. Plain strings here; hashing is done elsewhere. */
  readonly config: { readonly id: string; readonly hash: string };
  readonly coordinateConvention: typeof COORDINATE_CONVENTION;
  readonly seed?: number;
  readonly groundVariation: { readonly enabled: boolean; readonly tintRange: number };
  readonly boundary: { readonly topHeight: Mm; readonly thickness: Mm };
  readonly zones: readonly ZoneDef[];
  readonly pathways: readonly PathDef[];
  readonly crossLinks: readonly PathDef[];
}

export interface Layout {
  readonly header: LayoutHeader;
  readonly placements: readonly Placement[];
  readonly hidingAreas: readonly HidingArea[];
}
