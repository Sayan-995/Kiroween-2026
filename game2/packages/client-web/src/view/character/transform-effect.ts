const smoothstep = (x: number): number => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/**
 * The timing of a change of form for one character: the two bodies trade places in the middle of it, while the
 * panorama (TransformSky) covers the view. The scale blend is reported by outScale and inScale, which the view
 * applies to the bodies.
 */
export interface TransformEffect {
  /** Starts the effect. */
  play(): void;
  /** Moves the effect on. */
  update(deltaSeconds: number): void;
  readonly active: boolean;
  /** Scale of the body that is leaving: 1 at the start, 0 from the middle of the effect. */
  readonly outScale: number;
  /** Scale of the body that is arriving: 0 until the middle of the effect, 1 at the end. */
  readonly inScale: number;
}

export function createTransformEffect(durationSeconds: number): TransformEffect {
  let elapsed = durationSeconds;
  const progress = (): number => Math.min(1, elapsed / durationSeconds);

  return {
    play(): void {
      elapsed = 0;
    },
    update(deltaSeconds: number): void {
      if (elapsed < durationSeconds) elapsed += deltaSeconds;
    },
    get active(): boolean {
      return elapsed < durationSeconds;
    },
    get outScale(): number {
      return 1 - smoothstep(progress() / 0.5);
    },
    get inScale(): number {
      return smoothstep((progress() - 0.5) / 0.5);
    },
  };
}