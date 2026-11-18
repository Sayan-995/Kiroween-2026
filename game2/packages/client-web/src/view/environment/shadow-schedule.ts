/** Light direction changes smaller than this (per component) do not count as the sun moving. */
const SUN_EPSILON = 1e-4;

/**
 * Decides on which frames the sun's shadow map is drawn again. The map is redrawn when it has never been drawn (or was invalidated),
 * when the sun has moved, when the shadow area has moved `staleMeters` since the last draw, and otherwise once every `intervalFrames` frames.
 * With an interval of 1 it is redrawn every frame. State lives in the object, so each scene has its own.
 */
export interface ShadowSchedule {
  /** Sets how often the map is redrawn while nothing moves, and how far the area may move before it is redrawn at once. */
  configure(intervalFrames: number, staleMeters: number): void;
  /** Forces a redraw at the next call of `due`, for example after the map size or the area size changed. */
  invalidate(): void;
  /** Call once per frame with the centre of the shadow area and the direction to the sun. Gives true when the map must be drawn this frame. */
  due(cx: number, cy: number, cz: number, lx: number, ly: number, lz: number): boolean;
}

export function createShadowSchedule(intervalFrames = 1, staleMeters = 0.25): ShadowSchedule {
  let interval = Math.max(1, Math.floor(intervalFrames));
  let stale = Math.max(0, staleMeters);
  let valid = false;
  let framesSince = 0;
  let drawnX = 0;
  let drawnY = 0;
  let drawnZ = 0;
  let drawnLx = 0;
  let drawnLy = 0;
  let drawnLz = 0;

  return {
    configure(nextInterval, nextStale): void {
      interval = Math.max(1, Math.floor(nextInterval));
      stale = Math.max(0, nextStale);
    },
    invalidate(): void {
      valid = false;
    },
    due(cx, cy, cz, lx, ly, lz): boolean {
      framesSince += 1;
      const sunMoved =
        Math.abs(lx - drawnLx) > SUN_EPSILON || Math.abs(ly - drawnLy) > SUN_EPSILON || Math.abs(lz - drawnLz) > SUN_EPSILON;
      const moved = Math.hypot(cx - drawnX, cy - drawnY, cz - drawnZ);
      if (valid && !sunMoved && framesSince < interval && moved < stale) return false;
      valid = true;
      framesSince = 0;
      drawnX = cx;
      drawnY = cy;
      drawnZ = cz;
      drawnLx = lx;
      drawnLy = ly;
      drawnLz = lz;
      return true;
    },
  };
}
