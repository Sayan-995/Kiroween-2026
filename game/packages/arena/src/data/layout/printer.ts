import type { Shape } from "../geometry/index.js";
import type { Layout, PathDef, Placement } from "./types.js";
import { mmToMetresString, plainNumberString } from "./units.js";

export interface LayoutPrinter {
  print(layout: Layout): string;
}

/** A value already formatted as JSON text (numbers only). */
class Raw {
  constructor(readonly text: string) {}
}

type Json = Raw | string | boolean | readonly Json[] | { readonly [key: string]: Json | undefined };

const m = (mm: number): Raw => new Raw(mmToMetresString(mm));
const n = (value: number): Raw => new Raw(plainNumberString(value));

function shapeJson(shape: Shape): Json {
  switch (shape.type) {
    case "rect":
      return { type: "rect", cx: m(shape.cx), cz: m(shape.cz), halfW: m(shape.halfW), halfD: m(shape.halfD), yawDeg: n(shape.yawDeg) };
    case "circle":
      return { type: "circle", cx: m(shape.cx), cz: m(shape.cz), r: m(shape.r) };
    case "compound":
      return { type: "compound", parts: shape.parts.map(shapeJson) };
  }
}

function pathJson(path: PathDef): Json {
  return {
    id: path.id,
    points: path.points.map((p) => ({ x: m(p.x), z: m(p.z) })),
    width: m(path.width),
    side: path.side,
  };
}

function placementJson(p: Placement): Json {
  return {
    id: p.id,
    kind: p.kind,
    asset: p.asset,
    position: { x: m(p.position.x), y: m(p.position.y), z: m(p.position.z) },
    yaw: n(p.yaw),
    scale: n(p.scale),
    group: p.group,
    zone: p.zone,
    footprint: p.footprint === undefined ? undefined : shapeJson(p.footprint),
  };
}

/** Code-unit order, not locale order. */
function byId(a: { readonly id: string }, b: { readonly id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function write(value: Json, indent: string, out: string[]): void {
  if (value instanceof Raw) {
    out.push(value.text);
  } else if (typeof value === "string") {
    out.push(JSON.stringify(value));
  } else if (typeof value === "boolean") {
    out.push(value ? "true" : "false");
  } else if (Array.isArray(value)) {
    const items = value as readonly Json[];
    if (items.length === 0) {
      out.push("[]");
      return;
    }
    const inner = indent + "  ";
    out.push("[\n");
    items.forEach((item, i) => {
      out.push(inner);
      write(item, inner, out);
      out.push(i < items.length - 1 ? ",\n" : "\n");
    });
    out.push(indent + "]");
  } else {
    const entries = Object.entries(value as { [key: string]: Json | undefined }).filter(
      (entry): entry is [string, Json] => entry[1] !== undefined,
    );
    if (entries.length === 0) {
      out.push("{}");
      return;
    }
    const inner = indent + "  ";
    out.push("{\n");
    entries.forEach(([key, item], i) => {
      out.push(inner, JSON.stringify(key), ": ");
      write(item, inner, out);
      out.push(i < entries.length - 1 ? ",\n" : "\n");
    });
    out.push(indent + "}");
  }
}

export function createLayoutPrinter(): LayoutPrinter {
  return {
    print(layout: Layout): string {
      const h = layout.header;
      const doc: Json = {
        header: {
          formatVersion: n(h.formatVersion),
          arenaSize: { width: m(h.arenaSize.width), depth: m(h.arenaSize.depth) },
          config: { id: h.config.id, hash: h.config.hash },
          coordinateConvention: h.coordinateConvention,
          seed: h.seed === undefined ? undefined : n(h.seed),
          groundVariation: { enabled: h.groundVariation.enabled, tintRange: n(h.groundVariation.tintRange) },
          boundary: { topHeight: m(h.boundary.topHeight), thickness: m(h.boundary.thickness) },
          zones: h.zones.map((z) => ({ name: z.name, id: z.id, shape: shapeJson(z.shape) })),
          pathways: h.pathways.map(pathJson),
          crossLinks: h.crossLinks.map(pathJson),
        },
        placements: [...layout.placements].sort(byId).map(placementJson),
        hidingAreas: layout.hidingAreas.map((a) => ({
          id: a.id,
          cluster: a.cluster,
          footprint: shapeJson(a.footprint),
        })),
      };
      const out: string[] = [];
      write(doc, "", out);
      out.push("\n");
      return out.join("");
    },
  };
}
