import { shapeOps, type Shape } from "../../geometry/index.js";
import type { PointMm } from "../../layout/types.js";
import type { ValidationError } from "../../layout/result.js";
import type { LayoutRule, RuleContext } from "../rule-registry.js";
import { allowedModels, countErrors, makeError, placementsOfKind, type RuleTheme } from "./rules-6-9-support.js";

export const MIN_BUSHES_PER_CLUSTER = 5;
export const MAX_BUSHES_PER_CLUSTER = 15;
/** Largest distance from a cluster centre to a wall formation or pathway junction. */
export const CLUSTER_ANCHOR_DISTANCE_MM = 4000;
export const MIN_CLUSTER_QUADRANTS = 3;

export interface BushRuleOptions {
  readonly theme?: Pick<RuleTheme, "bush">;
}

/** Quadrant of a point: bit 0 is east (x >= 0), bit 1 is south (z >= 0). */
function quadrantOf(p: PointMm): number {
  return (p.x >= 0 ? 1 : 0) + (p.z >= 0 ? 2 : 0);
}

/** Rule 7: bush clusters. */
export function createBushRule(options: BushRuleOptions = {}): LayoutRule {
  return {
    id: "bushes",
    check(ctx: RuleContext): readonly ValidationError[] {
      const { layout, arena, registry } = ctx;
      const errors: ValidationError[] = [];
      const allowed = allowedModels(options.theme?.bush, registry, "bush");

      const clusters = new Map<string, { index: number; id: string; x: number; z: number }[]>();
      for (const { index, placement } of placementsOfKind(layout, "bush")) {
        const path = `placements[${index}]`;
        if (placement.group === undefined) {
          errors.push(makeError("bush-cluster-missing", path, `Bush '${placement.id}' has no cluster group`, placement.id));
          continue;
        }
        const members = clusters.get(placement.group) ?? [];
        members.push({ index, id: placement.id, x: placement.position.x, z: placement.position.z });
        clusters.set(placement.group, members);

        if (placement.zone !== "bush_cluster") {
          errors.push(
            makeError(
              "bush-cluster-zone",
              `${path}.zone`,
              `Bush '${placement.id}' of cluster '${placement.group}' is not in a bush_cluster zone`,
              placement.id,
            ),
          );
        }
        if (!allowed.has(placement.asset)) {
          errors.push(
            makeError(
              "bush-model",
              `${path}.asset`,
              `Bush '${placement.id}' of cluster '${placement.group}' uses '${placement.asset}', which is not a theme bush model`,
              placement.id,
            ),
          );
        }
        if (placement.footprint !== undefined) {
          errors.push(
            makeError(
              "bush-blocking-footprint",
              `${path}.footprint`,
              `Bush '${placement.id}' of cluster '${placement.group}' has a blocking footprint`,
              placement.id,
            ),
          );
        }
      }

      errors.push(...countErrors(clusters.size, "bushClusters", "bush-cluster", "placements", arena));

      const hidingByCluster = new Map<string, { index: number; footprint: Shape }[]>();
      layout.hidingAreas.forEach((area, index) => {
        const list = hidingByCluster.get(area.cluster) ?? [];
        list.push({ index, footprint: area.footprint });
        hidingByCluster.set(area.cluster, list);
        if (!clusters.has(area.cluster)) {
          errors.push(
            makeError(
              "bush-hiding-area-orphan",
              `hidingAreas[${index}]`,
              `Hiding area '${area.id}' names cluster '${area.cluster}', which has no bushes`,
            ),
          );
        }
      });

      const wallFootprints: Shape[] = [];
      for (const { placement } of placementsOfKind(layout, "wall")) {
        if (placement.footprint !== undefined) wallFootprints.push(placement.footprint);
      }
      const junctions: PointMm[] = [];
      for (const path of [...layout.header.pathways, ...layout.header.crossLinks]) junctions.push(...path.points);

      const quadrants = new Set<number>();
      for (const [cluster, members] of [...clusters].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
        if (members.length < MIN_BUSHES_PER_CLUSTER || members.length > MAX_BUSHES_PER_CLUSTER) {
          errors.push(
            makeError(
              "bush-cluster-size",
              "placements",
              `Bush cluster '${cluster}' has ${members.length} bushes, expected ${MIN_BUSHES_PER_CLUSTER} to ${MAX_BUSHES_PER_CLUSTER}`,
            ),
          );
        }

        const centre: PointMm = {
          x: Math.floor(members.reduce((s, m) => s + m.x, 0) / members.length),
          z: Math.floor(members.reduce((s, m) => s + m.z, 0) / members.length),
        };
        quadrants.add(quadrantOf(centre));

        const limit = CLUSTER_ANCHOR_DISTANCE_MM;
        const point: Shape = { type: "circle", cx: centre.x, cz: centre.z, r: 0 };
        const nearJunction = junctions.some((j) => {
          const dx = j.x - centre.x;
          const dz = j.z - centre.z;
          return dx * dx + dz * dz <= limit * limit;
        });
        const nearWall = !nearJunction && wallFootprints.some((fp) => shapeOps.distance(point, fp) <= limit);
        if (!nearJunction && !nearWall) {
          errors.push(
            makeError(
              "bush-cluster-anchor",
              "placements",
              `Bush cluster '${cluster}' has its centre more than ${limit} mm from every wall formation and pathway junction`,
            ),
          );
        }

        const hiding = hidingByCluster.get(cluster) ?? [];
        if (hiding.length !== 1) {
          errors.push(
            makeError(
              "bush-hiding-area",
              "hidingAreas",
              `Bush cluster '${cluster}' has ${hiding.length} hiding footprints, expected exactly 1`,
            ),
          );
        } else {
          const only = hiding[0];
          const outside = only === undefined ? [] : members.filter((m) => !shapeOps.contains(only.footprint, m.x, m.z));
          for (const m of outside) {
            errors.push(
              makeError(
                "bush-hiding-area",
                `hidingAreas[${only?.index ?? 0}]`,
                `Hiding footprint of bush cluster '${cluster}' does not cover bush '${m.id}'`,
                m.id,
              ),
            );
          }
        }
      }

      if (clusters.size > 0 && quadrants.size < MIN_CLUSTER_QUADRANTS) {
        errors.push(
          makeError(
            "bush-cluster-quadrants",
            "placements",
            `Bush clusters cover ${quadrants.size} quadrants, expected at least ${MIN_CLUSTER_QUADRANTS}`,
          ),
        );
      }
      return errors;
    },
  };
}
