/** Settings for movement. Defaults live in `@game2/sim` (DEFAULT_MOVEMENT_CONFIG). Lengths are metres, angles degrees. */
export interface MovementConfig {
  readonly fixedStepHz: number;
  readonly moveSpeed: number;
  /** Top speed while sprinting (Shift and forward). */
  readonly sprintSpeed: number;
  /** Top speed while aiming down the sights. */
  readonly aimSpeed: number;
  readonly groundAcceleration: number;
  readonly airAcceleration: number;
  readonly gravity: number;
  readonly jumpHeight: number;
  readonly terminalFallSpeed: number;
  readonly capsuleRadius: number;
  readonly capsuleHeight: number;
  readonly maxSlopeClimbAngleDeg: number;
  readonly minSlopeSlideAngleDeg: number;
  readonly maxStepHeight: number;
  readonly minStepWidth: number;
  readonly snapToGroundDistance: number;
  readonly killMargin: number;
  readonly maxStepsPerFrame: number;
}
