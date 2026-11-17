import { type AnimationAction, AnimationMixer, LoopOnce, LoopRepeat, type Object3D } from 'three';
import { CreatureRig } from '../rig/rig';
import { buildEagleClips, EAGLE_CLIP_NAMES, EAGLE_ONE_SHOT_CLIPS, type EagleClipName, measureEaglePerchedHeight, measureEagleStandHeight } from './eagle-clips';
import { type EaglePosture, resolveEaglePosture } from './eagle-posture';
import { EAGLE_RIG } from './eagle-rig';

export type EagleState = EagleClipName;

/** Which state may follow which. A request outside this table is refused, so the game cannot skip from the ground to a dive. */
const ALLOWED: Readonly<Record<EagleState, readonly EagleState[]>> = {
  stand: ['walk', 'run', 'takeoff'],
  walk: ['stand', 'run', 'takeoff'],
  run: ['walk', 'stand', 'takeoff'],
  takeoff: ['flap', 'glide'],
  flap: ['glide', 'dive', 'land'],
  glide: ['flap', 'dive', 'land'],
  dive: ['flap', 'glide', 'land'],
  land: ['stand'],
};

/** States that end by themselves and move on. */
const FOLLOWED_BY: Readonly<Partial<Record<EagleState, EagleState>>> = { takeoff: 'flap', land: 'stand' };

const FADE_SECONDS: Readonly<Record<EagleState, number>> = {
  stand: 0.3,
  walk: 0.25,
  run: 0.25,
  takeoff: 0.2,
  flap: 0.25,
  glide: 0.4,
  dive: 0.25,
  land: 0.3,
};

/** Speed at which one walk loop looks right without sliding, in metres per second. */
const WALK_REFERENCE_SPEED = 1.1;
/** The walk clip is not played faster than this, however fast the bird runs: it hops, it does not blur. */
const WALK_MAX_TIME_SCALE = 3;
/** The same for the run clip, whose strides are longer. */
const RUN_REFERENCE_SPEED = 2;

/**
 * Plays the eagle's animations on a loaded eagle model. It owns one mixer, one set of clips and the current state,
 * so every eagle in a room has its own and nothing is shared between them.
 */
export class EagleAnimator {
  private readonly mixer: AnimationMixer;
  private readonly actions: ReadonlyMap<EagleState, AnimationAction>;
  private current: EagleState = 'stand';
  /** Height of the pelvis above the origin, in metres, in every pose of the clips. The body pitches and banks about this height. */
  readonly standHeightMeters: number;
  /** Height of the top of the standing bird above the ground, in metres, at the scale of the loaded model. */
  readonly perchedHeightMeters: number;

  /** Binds the rig to the loaded model and bakes the clips. The model must still be in its rest pose. */
  static create(model: Object3D, posture?: Partial<EaglePosture>): EagleAnimator {
    const rig = CreatureRig.bind(model, EAGLE_RIG);
    return new EagleAnimator(rig, resolveEaglePosture(posture));
  }

  private constructor(
    readonly rig: CreatureRig,
    readonly posture: EaglePosture,
  ) {
    this.mixer = new AnimationMixer(rig.root);
    this.standHeightMeters = measureEagleStandHeight(rig, posture);
    this.perchedHeightMeters = measureEaglePerchedHeight(rig, posture);
    const clips = buildEagleClips(rig, posture);
    const actions = new Map<EagleState, AnimationAction>();
    for (const name of EAGLE_CLIP_NAMES) {
      const action = this.mixer.clipAction(clips[name]);
      if (EAGLE_ONE_SHOT_CLIPS.includes(name)) {
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
      } else {
        action.setLoop(LoopRepeat, Number.POSITIVE_INFINITY);
      }
      actions.set(name, action);
    }
    this.actions = actions;
    this.mixer.addEventListener('finished', (event) => {
      const finished = [...actions].find(([, action]) => action === event.action)?.[0];
      const next = finished ? FOLLOWED_BY[finished] : undefined;
      if (finished === this.current && next) this.enter(next);
    });
    this.start('stand');
  }

  get state(): EagleState {
    return this.current;
  }

  /** Asks for a state. Returns false when the current state cannot go there. */
  request(next: EagleState): boolean {
    if (next === this.current) return true;
    if (!ALLOWED[this.current].includes(next)) return false;
    this.enter(next);
    return true;
  }

  /** Goes to a state at once whatever the current one is, with the cross-fade of that state. Use it when `request` refuses a jump. */
  setState(next: EagleState): void {
    if (next === this.current) return;
    this.enter(next);
  }

  /** Walk and run animation speed for a ground speed in metres per second. */
  setWalkSpeed(metresPerSecond: number): void {
    this.action('walk').timeScale = Math.min(WALK_MAX_TIME_SCALE, Math.max(0.2, metresPerSecond / WALK_REFERENCE_SPEED));
    this.action('run').timeScale = Math.min(WALK_MAX_TIME_SCALE, Math.max(0.2, metresPerSecond / RUN_REFERENCE_SPEED));
  }

  update(deltaSeconds: number): void {
    this.mixer.update(deltaSeconds);
  }

  /** Stops every action and drops what the mixer cached for this model. */
  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.rig.root);
  }

  /** Shows one frame of a clip without playing. For tools and screenshots. */
  scrub(name: EagleState, seconds: number): void {
    this.mixer.stopAllAction();
    const action = this.action(name);
    action.reset();
    action.play();
    action.paused = true;
    action.time = seconds;
    this.current = name;
    this.mixer.update(0);
  }

  private start(name: EagleState): void {
    const action = this.action(name);
    action.reset().play();
    this.current = name;
  }

  private enter(next: EagleState): void {
    const from = this.action(this.current);
    const to = this.action(next);
    to.reset();
    to.timeScale = next === 'walk' || next === 'run' ? to.timeScale : 1;
    to.play();
    from.crossFadeTo(to, FADE_SECONDS[next], false);
    this.current = next;
  }

  private action(name: EagleState): AnimationAction {
    const action = this.actions.get(name);
    if (!action) throw new Error(`No clip for the state "${name}".`);
    return action;
  }
}
