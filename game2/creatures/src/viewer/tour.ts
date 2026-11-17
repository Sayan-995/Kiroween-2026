import type { EagleState } from '../eagle/eagle-animator';

export interface TourStage {
  readonly state: EagleState;
  readonly seconds: number;
  /** Ground speed in metres per second. */
  readonly speed: number;
  /** Height the actor origin reaches by the end of the stage. */
  readonly toHeight: number;
  /** Nose-up angle of the whole body while the stage runs: the game would take this from the flight path. */
  readonly pitchDegrees: number;
}

/** A route through every state: stand, walk, take off, climb, glide, dive, recover and land. */
export const TOUR: readonly TourStage[] = [
  { state: 'stand', seconds: 2, speed: 0, toHeight: 0, pitchDegrees: 0 },
  { state: 'walk', seconds: 4, speed: 0.7, toHeight: 0, pitchDegrees: 0 },
  { state: 'takeoff', seconds: 1.2, speed: 2, toHeight: 0.4, pitchDegrees: 15 },
  { state: 'flap', seconds: 3.2, speed: 4, toHeight: 7, pitchDegrees: 12 },
  { state: 'glide', seconds: 3.5, speed: 6, toHeight: 7, pitchDegrees: 0 },
  { state: 'dive', seconds: 2, speed: 9, toHeight: 2.5, pitchDegrees: -50 },
  { state: 'flap', seconds: 1.6, speed: 5, toHeight: 3.2, pitchDegrees: 10 },
  { state: 'glide', seconds: 2, speed: 4.5, toHeight: 2.6, pitchDegrees: -4 },
  { state: 'land', seconds: 1.6, speed: 2, toHeight: 0, pitchDegrees: 0 },
  { state: 'stand', seconds: 2, speed: 0, toHeight: 0, pitchDegrees: 0 },
];
