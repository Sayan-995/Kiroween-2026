import type { PrimitiveShape, Shape } from "../geometry/index.js";
import type { Result, ValidationError } from "./result.js";
import { layoutJsonSchema, type LayoutJson } from "./schema.js";
import {
  LAYOUT_FORMAT_VERSION,
  type HidingArea,
  type Kind,
  type Layout,
  type PathDef,
  type Placement,
  type Side,
  type ZoneDef,
  type ZoneName,
} from "./types.js";
import { metresToMm } from "./units.js";

export interface LayoutParser {
  /** Parse JSON text. */
  parse(json: string): Result<Layout, ValidationError>;
  /** Parse an already decoded JSON value. */
  parseValue(value: unknown): Result<Layout, ValidationError>;
}

function formatPath(path: readonly PropertyKey[]): string {
  let out = "";
  for (const part of path) {
    if (typeof part === "number") out += `[${part}]`;
    else out += out === "" ? String(part) : `.${String(part)}`;
  }
  return out;
}

function valueAt(root: unknown, path: readonly PropertyKey[]): unknown {
  let current: unknown = root;
  for (const part of path) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<PropertyKey, unknown>)[part];
  }
  return current;
}

function placementIdFor(root: unknown, path: readonly PropertyKey[]): string | undefined {
  if (path[0] !== "placements" || typeof path[1] !== "number") return undefined;
  const id = valueAt(root, ["placements", path[1], "id"]);
  return typeof id === "string" ? id : undefined;
}

function makeError(
  root: unknown,
  path: readonly PropertyKey[],
  code: string,
  message: string,
): ValidationError {
  const placementId = placementIdFor(root, path);
  const base = { code, path: formatPath(path), message };
  return placementId === undefined ? base : { ...base, placementId };
}

function collectErrors(root: unknown, issues: readonly import("zod").core.$ZodIssue[]): ValidationError[] {
  const errors: ValidationError[] = [];
  for (const issue of issues) {
    if (issue.code === "unrecognized_keys") {
      for (const key of issue.keys) {
        errors.push(makeError(root, [...issue.path, key], "unknown-field", `unknown field "${key}"`));
      }
      continue;
    }
    if (issue.code === "custom") {
      const params = (issue as { params?: { code?: unknown } }).params;
      const code = typeof params?.code === "string" ? params.code : "invalid-value";
      errors.push(makeError(root, issue.path, code, issue.message));
      continue;
    }
    if (valueAt(root, issue.path) === undefined) {
      errors.push(makeError(root, issue.path, "field-missing", `missing required field "${formatPath(issue.path)}"`));
      continue;
    }
    errors.push(makeError(root, issue.path, "invalid-value", issue.message));
  }
  return errors;
}

function mm(metres: number): number {
  const value = metresToMm(metres);
  if (value === undefined) throw new RangeError(`not exact millimetres: ${metres}`);
  return value;
}

function convertShape(json: LayoutJson["header"]["zones"][number]["shape"]): Shape {
  switch (json.type) {
    case "rect":
      return { type: "rect", cx: mm(json.cx), cz: mm(json.cz), halfW: mm(json.halfW), halfD: mm(json.halfD), yawDeg: json.yawDeg };
    case "circle":
      return { type: "circle", cx: mm(json.cx), cz: mm(json.cz), r: mm(json.r) };
    case "compound":
      return {
        type: "compound",
        parts: json.parts.map((part): PrimitiveShape => convertShape(part) as PrimitiveShape),
      };
  }
}

function convertPath(json: LayoutJson["header"]["pathways"][number]): PathDef {
  const base = {
    id: json.id,
    points: json.points.map((p) => ({ x: mm(p.x), z: mm(p.z) })),
    width: mm(json.width),
  };
  return json.side === undefined ? base : { ...base, side: json.side as Side };
}

function convertPlacement(json: LayoutJson["placements"][number]): Placement {
  return {
    id: json.id,
    kind: json.kind as Kind,
    asset: json.asset,
    position: { x: mm(json.position.x), y: mm(json.position.y), z: mm(json.position.z) },
    yaw: json.yaw,
    scale: json.scale,
    ...(json.group === undefined ? {} : { group: json.group }),
    ...(json.zone === undefined ? {} : { zone: json.zone as ZoneName }),
    ...(json.footprint === undefined ? {} : { footprint: convertShape(json.footprint) }),
  };
}

function convert(json: LayoutJson): Layout {
  const h = json.header;
  const zones: ZoneDef[] = h.zones.map((z) => ({ name: z.name as ZoneName, id: z.id, shape: convertShape(z.shape) }));
  const hidingAreas: HidingArea[] = json.hidingAreas.map((a) => ({
    id: a.id,
    cluster: a.cluster,
    footprint: convertShape(a.footprint),
  }));
  return {
    header: {
      formatVersion: LAYOUT_FORMAT_VERSION,
      arenaSize: { width: mm(h.arenaSize.width), depth: mm(h.arenaSize.depth) },
      config: { id: h.config.id, hash: h.config.hash },
      coordinateConvention: h.coordinateConvention,
      ...(h.seed === undefined ? {} : { seed: h.seed }),
      groundVariation: { enabled: h.groundVariation.enabled, tintRange: h.groundVariation.tintRange },
      boundary: { topHeight: mm(h.boundary.topHeight), thickness: mm(h.boundary.thickness) },
      zones,
      pathways: h.pathways.map(convertPath),
      crossLinks: h.crossLinks.map(convertPath),
    },
    placements: json.placements.map(convertPlacement),
    hidingAreas,
  };
}

function parseValue(value: unknown): Result<Layout, ValidationError> {
  if (typeof value === "object" && value !== null) {
    const header = (value as { header?: unknown }).header;
    if (typeof header === "object" && header !== null && "formatVersion" in header) {
      const version = (header as { formatVersion: unknown }).formatVersion;
      if (version !== LAYOUT_FORMAT_VERSION) {
        return {
          ok: false,
          errors: [
            {
              code: "unsupported-format-version",
              path: "header.formatVersion",
              message: `unsupported format version ${JSON.stringify(version) ?? String(version)}; supported: ${LAYOUT_FORMAT_VERSION}`,
            },
          ],
        };
      }
    }
  }
  const parsed = layoutJsonSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false, errors: collectErrors(value, parsed.error.issues) };
  }
  return { ok: true, value: convert(parsed.data) };
}

export function createLayoutParser(): LayoutParser {
  return {
    parseValue,
    parse(json: string): Result<Layout, ValidationError> {
      let value: unknown;
      try {
        value = JSON.parse(json);
      } catch (error) {
        return {
          ok: false,
          errors: [
            {
              code: "invalid-json",
              path: "",
              message: error instanceof Error ? error.message : "invalid JSON",
            },
          ],
        };
      }
      return parseValue(value);
    },
  };
}
