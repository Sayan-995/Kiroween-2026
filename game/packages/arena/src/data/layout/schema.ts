import { z } from "zod";
import { COORDINATE_CONVENTION, KINDS, LAYOUT_FORMAT_VERSION, SIDES, ZONE_NAMES } from "./types.js";
import { metresToMm } from "./units.js";

/**
 * Structure schema for the Layout JSON document (format version 1).
 * It describes the JSON form: lengths are metres with at most three
 * fractional digits. Rule checks (counts, overlap, registry lookups, header
 * versus config) are not part of this schema.
 */

const metres = z.number().refine((v) => metresToMm(v) !== undefined, {
  message: "must be a decimal number of metres with at most 3 fractional digits",
  params: { code: "decimal-precision" },
});

const positiveMetres = metres.refine((v) => v > 0, {
  message: "must be greater than 0",
  params: { code: "out-of-range" },
});

const nonNegativeMetres = metres.refine((v) => v >= 0, {
  message: "must be 0 or greater",
  params: { code: "out-of-range" },
});

const idString = z.string().min(1).max(64);

const rectJson = z.strictObject({
  type: z.literal("rect"),
  cx: metres,
  cz: metres,
  halfW: nonNegativeMetres,
  halfD: nonNegativeMetres,
  yawDeg: z.number().int(),
});

const circleJson = z.strictObject({
  type: z.literal("circle"),
  cx: metres,
  cz: metres,
  r: nonNegativeMetres,
});

const primitiveJson = z.discriminatedUnion("type", [rectJson, circleJson]);

const compoundJson = z.strictObject({
  type: z.literal("compound"),
  parts: z.array(primitiveJson).min(1),
});

export const footprintJsonSchema = z.discriminatedUnion("type", [rectJson, circleJson, compoundJson]);

const pointJson = z.strictObject({ x: metres, z: metres });

const pathJson = z.strictObject({
  id: idString,
  points: z.array(pointJson).min(2),
  width: positiveMetres,
  side: z.enum(SIDES as [string, ...string[]]).optional(),
});

const zoneJson = z.strictObject({
  name: z.enum(ZONE_NAMES as [string, ...string[]]),
  id: idString,
  shape: footprintJsonSchema,
});

const placementJson = z.strictObject({
  id: idString,
  kind: z.enum(KINDS as [string, ...string[]]),
  asset: z.string().min(1).max(128),
  position: z.strictObject({ x: metres, y: metres, z: metres }),
  yaw: z
    .number()
    .refine((v) => v >= 0 && v < 360, { message: "must be in [0, 360)", params: { code: "out-of-range" } }),
  scale: z
    .number()
    .refine((v) => v > 0 && v <= 100, { message: "must be in (0, 100]", params: { code: "out-of-range" } }),
  group: z.string().min(1).max(64).optional(),
  zone: z.enum(ZONE_NAMES as [string, ...string[]]).optional(),
  footprint: footprintJsonSchema.optional(),
});

const hidingAreaJson = z.strictObject({
  id: idString,
  cluster: idString,
  footprint: footprintJsonSchema,
});

const headerJson = z.strictObject({
  formatVersion: z.literal(LAYOUT_FORMAT_VERSION),
  arenaSize: z.strictObject({ width: positiveMetres, depth: positiveMetres }),
  config: z.strictObject({ id: z.string().min(1).max(64), hash: z.string().min(1) }),
  coordinateConvention: z.literal(COORDINATE_CONVENTION),
  seed: z.number().int().min(0).max(4294967295).optional(),
  groundVariation: z.strictObject({
    enabled: z.boolean(),
    tintRange: z.number().min(0).max(1),
  }),
  boundary: z.strictObject({ topHeight: nonNegativeMetres, thickness: positiveMetres }),
  zones: z.array(zoneJson),
  pathways: z.array(pathJson),
  crossLinks: z.array(pathJson),
});

export const layoutJsonSchema = z.strictObject({
  header: headerJson,
  placements: z.array(placementJson),
  hidingAreas: z.array(hidingAreaJson),
});

export type LayoutJson = z.infer<typeof layoutJsonSchema>;
