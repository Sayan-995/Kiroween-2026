import type { ResolvedArena, ZoneLayoutResult } from "../generator/registries/index.js";
import type { ValidationError } from "./result.js";
import { COORDINATE_CONVENTION, LAYOUT_FORMAT_VERSION, type Layout, type LayoutHeader } from "./types.js";
import type { Mm } from "../geometry/index.js";

export interface HeaderBoundary {
  readonly topHeight: Mm;
  readonly thickness: Mm;
}

export interface HeaderGround {
  readonly enabled: boolean;
  readonly tintRange: number;
}

/**
 * Build the Layout header. Sizes stay in millimetres in memory; the printer
 * writes them as metres.
 */
export function buildHeader(
  arena: ResolvedArena,
  zoneLayout: ZoneLayoutResult,
  boundary: HeaderBoundary,
  ground: HeaderGround,
): LayoutHeader {
  return {
    formatVersion: LAYOUT_FORMAT_VERSION,
    arenaSize: { width: arena.widthMm, depth: arena.depthMm },
    config: { id: arena.configId, hash: arena.configHash },
    coordinateConvention: COORDINATE_CONVENTION,
    groundVariation: { enabled: ground.enabled, tintRange: ground.tintRange },
    boundary: { topHeight: boundary.topHeight, thickness: boundary.thickness },
    zones: zoneLayout.zones,
    pathways: zoneLayout.pathways,
    crossLinks: zoneLayout.crossLinks,
  };
}

function missing(path: string): ValidationError {
  return { code: "field-missing", path, message: `missing required field "${path}"` };
}

function isNonEmptyString(value: unknown): boolean {
  return typeof value === "string" && value.length > 0;
}

/**
 * Header rule checks against the resolved config: missing fields, arena size
 * and config id and hash. Returns every error found.
 */
export function verifyHeader(layout: Layout, arena: ResolvedArena): readonly ValidationError[] {
  const errors: ValidationError[] = [];
  const h = layout.header as Partial<LayoutHeader> | undefined;
  if (h === undefined || h === null) return [missing("header")];

  if (h.formatVersion === undefined) errors.push(missing("header.formatVersion"));
  else if (h.formatVersion !== LAYOUT_FORMAT_VERSION) {
    errors.push({
      code: "unsupported-format-version",
      path: "header.formatVersion",
      message: `unsupported format version ${String(h.formatVersion)}; supported: ${LAYOUT_FORMAT_VERSION}`,
    });
  }

  if (h.arenaSize === undefined) {
    errors.push(missing("header.arenaSize"));
  } else {
    if (h.arenaSize.width === undefined) errors.push(missing("header.arenaSize.width"));
    else if (h.arenaSize.width !== arena.widthMm) {
      errors.push({
        code: "size-mismatch",
        path: "header.arenaSize.width",
        message: `header width ${h.arenaSize.width} mm differs from config width ${arena.widthMm} mm`,
      });
    }
    if (h.arenaSize.depth === undefined) errors.push(missing("header.arenaSize.depth"));
    else if (h.arenaSize.depth !== arena.depthMm) {
      errors.push({
        code: "size-mismatch",
        path: "header.arenaSize.depth",
        message: `header depth ${h.arenaSize.depth} mm differs from config depth ${arena.depthMm} mm`,
      });
    }
  }

  if (h.config === undefined) {
    errors.push(missing("header.config"));
  } else {
    if (!isNonEmptyString(h.config.id)) errors.push(missing("header.config.id"));
    else if (h.config.id !== arena.configId) {
      errors.push({
        code: "config-id-mismatch",
        path: "header.config.id",
        message: `header config id "${h.config.id}" differs from config id "${arena.configId}"`,
      });
    }
    if (!isNonEmptyString(h.config.hash)) errors.push(missing("header.config.hash"));
    else if (h.config.hash !== arena.configHash) {
      errors.push({
        code: "config-hash-mismatch",
        path: "header.config.hash",
        message: `header config hash ${h.config.hash} differs from config hash ${arena.configHash}`,
      });
    }
  }

  if (h.coordinateConvention === undefined) errors.push(missing("header.coordinateConvention"));
  if (h.groundVariation === undefined) errors.push(missing("header.groundVariation"));
  if (h.boundary === undefined) errors.push(missing("header.boundary"));
  if (h.zones === undefined) errors.push(missing("header.zones"));
  if (h.pathways === undefined) errors.push(missing("header.pathways"));
  if (h.crossLinks === undefined) errors.push(missing("header.crossLinks"));

  return errors;
}
