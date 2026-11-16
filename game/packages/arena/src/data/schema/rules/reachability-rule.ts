import { shapeOps as defaultShapeOps, type RectShape } from "../../geometry/index.js";
import type { ValidationError } from "../../layout/result.js";
import type { LayoutRule, RuleContext } from "../rule-registry.js";
import { blockingFootprints } from "./blocking-footprints.js";
import type { RuleOptions } from "./overlap-rule.js";

/** Cell flags, all kept in one Uint8Array. */
const RAW = 1; // a footprint touches the cell
const BLOCKED = 2; // the cell is inside an inflated footprint
const SEEN = 4; // the flood fill has visited the cell

/**
 * Rule 13: occupancy grid flood fill from the `center` zone. Footprints are rasterised, inflated by
 * ceil(agentRadius / cell) cells, and every open component the fill does not reach is reported with
 * its bounding coordinates. One Uint8Array and one Int32Array are allocated per validation.
 */
export function createReachabilityRule(options: RuleOptions = {}): LayoutRule {
  const ops = options.ops ?? defaultShapeOps;
  return {
    id: "reachability",
    check(ctx: RuleContext): readonly ValidationError[] {
      const { widthMm, depthMm, halfWidthMm, halfDepthMm, reachabilityCellMm: cell, agentRadiusMm } = ctx.arena;
      const cols = Math.ceil(widthMm / cell);
      const rows = Math.ceil(depthMm / cell);
      const total = cols * rows;
      const grid = new Uint8Array(total);
      const queue = new Int32Array(total);
      const x0 = -halfWidthMm;
      const z0 = -halfDepthMm;
      const half = Math.ceil(cell / 2);
      const colOf = (x: number): number => Math.min(cols - 1, Math.max(0, Math.floor((x - x0) / cell)));
      const rowOf = (z: number): number => Math.min(rows - 1, Math.max(0, Math.floor((z - z0) / cell)));

      // 1. Rasterise footprints exactly: a cell is raw when its square touches the shape.
      for (const f of blockingFootprints(ctx.layout)) {
        const box = ops.bounds(f.shape);
        if (box.maxX < x0 || box.minX > x0 + cols * cell || box.maxZ < z0 || box.minZ > z0 + rows * cell) continue;
        // One extra mm on each side so cells that only touch the footprint are tested too.
        const c1 = colOf(box.maxX + 1);
        const r1 = rowOf(box.maxZ + 1);
        for (let r = rowOf(box.minZ - 1); r <= r1; r += 1) {
          for (let c = colOf(box.minX - 1); c <= c1; c += 1) {
            const square: RectShape = {
              type: "rect",
              cx: x0 + c * cell + half,
              cz: z0 + r * cell + half,
              halfW: half,
              halfD: half,
              yawDeg: 0,
            };
            if (ops.overlaps(f.shape, square)) grid[r * cols + c] = (grid[r * cols + c] as number) | RAW;
          }
        }
      }

      // 2. Inflate by ceil(agentRadius / cell) cells (round brush, so coarse cells stay conservative).
      const k = Math.ceil(agentRadiusMm / cell);
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          if (((grid[r * cols + c] as number) & RAW) === 0) continue;
          for (let dr = -k; dr <= k; dr += 1) {
            const rr = r + dr;
            if (rr < 0 || rr >= rows) continue;
            for (let dc = -k; dc <= k; dc += 1) {
              const cc = c + dc;
              if (cc < 0 || cc >= cols || dr * dr + dc * dc > k * k) continue;
              grid[rr * cols + cc] = (grid[rr * cols + cc] as number) | BLOCKED;
            }
          }
        }
      }

      // 3. Flood fill from every open cell whose centre lies in the center zone.
      const centerZone = ctx.layout.header.zones.find((z) => z.name === "center");
      if (centerZone === undefined) {
        return [{ code: "reachability-no-center", path: "header.zones", message: "Layout has no center zone to start from" }];
      }
      let head = 0;
      let tail = 0;
      const push = (i: number): void => {
        grid[i] = (grid[i] as number) | SEEN;
        queue[tail] = i;
        tail += 1;
      };
      const drain = (onCell?: (c: number, r: number) => void): void => {
        while (head < tail) {
          const i = queue[head] as number;
          head += 1;
          const c = i % cols;
          const r = (i - c) / cols;
          onCell?.(c, r);
          if (c > 0 && (grid[i - 1] as number) === 0) push(i - 1);
          if (c < cols - 1 && (grid[i + 1] as number) === 0) push(i + 1);
          if (r > 0 && (grid[i - cols] as number) === 0) push(i - cols);
          if (r < rows - 1 && (grid[i + cols] as number) === 0) push(i + cols);
        }
      };

      const box = ops.bounds(centerZone.shape);
      const c1 = colOf(box.maxX);
      const r1 = rowOf(box.maxZ);
      for (let r = rowOf(box.minZ); r <= r1; r += 1) {
        for (let c = colOf(box.minX); c <= c1; c += 1) {
          const i = r * cols + c;
          if ((grid[i] as number) !== 0) continue;
          if (ops.contains(centerZone.shape, x0 + c * cell + half, z0 + r * cell + half)) push(i);
        }
      }
      if (tail === 0) {
        return [
          {
            code: "reachability-no-center",
            path: "header.zones",
            message: "No open ground inside the center zone to start the reachability fill from",
          },
        ];
      }
      drain();

      // 4. Every open cell still unvisited belongs to an unreachable region.
      const errors: ValidationError[] = [];
      for (let start = 0; start < total; start += 1) {
        if ((grid[start] as number) !== 0) continue;
        let minC = cols;
        let maxC = -1;
        let minR = rows;
        let maxR = -1;
        let cells = 0;
        push(start);
        drain((c, r) => {
          cells += 1;
          if (c < minC) minC = c;
          if (c > maxC) maxC = c;
          if (r < minR) minR = r;
          if (r > maxR) maxR = r;
        });
        const minX = x0 + minC * cell;
        const maxX = Math.min(x0 + widthMm, x0 + (maxC + 1) * cell);
        const minZ = z0 + minR * cell;
        const maxZ = Math.min(z0 + depthMm, z0 + (maxR + 1) * cell);
        errors.push({
          code: "unreachable-region",
          path: "placements",
          message: `Open ground from (${minX}, ${minZ}) to (${maxX}, ${maxZ}) mm (${cells} cells) cannot be reached from the center zone`,
        });
      }
      return errors;
    },
  };
}
