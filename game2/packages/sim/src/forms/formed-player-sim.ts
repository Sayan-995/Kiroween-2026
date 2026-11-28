import { SOLDIER_FORM } from '@game2/contracts';
import type { Bounds3, FormId, InputFrame, PhysicsWorld, PlayerState, Vec3 } from '@game2/contracts';
import type { PlayerSim } from '../player-sim.js';
import { createCooldown } from './dive-ability.js';
import type { Cooldown } from './dive-ability.js';
import { createFlier } from './flier.js';
import type { FormRegistry } from './form-registry.js';
import type { Facing, Locomotion, LocomotionDeps } from './locomotion.js';
import { createWalker } from './walker.js';

export type TransformRefusal = 'locked' | 'no-room' | 'disabled';
export type TransformResult = { readonly ok: true; readonly from: FormId; readonly to: FormId } | { readonly ok: false; readonly reason: TransformRefusal };

export interface FormedPlayerSimDeps {
  readonly world: PhysicsWorld;
  readonly bounds: Bounds3;
  /** Feet position where the player starts and respawns. */
  readonly spawn: Vec3;
  readonly registry: FormRegistry;
  /**
   * The forms the player may change into, the soldier included. Defaults to all of them. A function is asked at each
   * change of form, so the list can grow during play (for example when a form's model arrives later).
   */
  readonly enabledForms?: readonly FormId[] | (() => readonly FormId[]);
  /** The player's actor id: the physics lets every body of this player pass through the player's own obstacle. */
  readonly owner?: string;
}

/**
 * The player simulation with forms. It implements the same port as the plain player simulation, owns one Locomotion
 * per form (created when the form is first used), hands the character from one to the next on a Transformation,
 * and keeps the one dive cooldown of the player.
 */
export interface FormedPlayerSim extends PlayerSim {
  readonly form: FormId;
  /** What the body is doing in its form, '' when the form has no phases. */
  readonly motion: string;
  /** The direction the body faces (the aim for the soldier, the heading for an animal). */
  readonly facing: Facing;
  /** True while the controls are neutral after a Transformation. */
  readonly transforming: boolean;
  /** The forms the player may change into, the soldier included, in the registry's order. */
  readonly enabledForms: readonly FormId[];
  /** The animal that a transform request turns the soldier into. Undefined: requests cycle through every enabled form. */
  readonly animal: FormId | undefined;
  /** The form the next transform request changes into (the current form when there is no other). */
  readonly nextForm: FormId;
  /**
   * Picks the animal that a transform request turns the soldier into; from an animal a request goes back to the soldier.
   * Returns false, and changes nothing, for the soldier or a form that is not enabled.
   */
  chooseAnimal(id: FormId): boolean;
  readonly diveCooldown: { readonly ticksLeft: number; readonly ticksTotal: number };
  readonly diveActive: boolean;
  /** True while the fire button aims a dive. */
  readonly diveAiming: boolean;
  /** Where the running dive ends; undefined when none runs. */
  readonly diveTarget: Vec3 | undefined;
  /** Share (0 to 1) of the full charge of the jump being charged or flown; undefined when there is none. */
  readonly jumpCharge: number | undefined;
  /** Ends a running dive, for example after it hit something. */
  endDive(): void;
  readonly biteCooldown: { readonly ticksLeft: number; readonly ticksTotal: number };
  /** The aimed leap's cooldown (Kong): a new leap can be aimed only once it is 0. */
  readonly leapCooldown: { readonly ticksLeft: number; readonly ticksTotal: number };
  /** True while the lunge of a bite runs. */
  readonly biteActive: boolean;
  /** Horizontal direction of a bite that can still hit; undefined otherwise. */
  readonly biteDirection: Vec3 | undefined;
  /** The running bite reached a target and hits nothing more. */
  endBite(): void;
  /** While the bite key is held past a tap: metres the aimed strike's lunge will carry the head; undefined otherwise. */
  readonly biteAim: number | undefined;
  /** The result of the last transform request since this was last called (it clears it), or undefined when there was none. */
  takeTransformResult(): TransformResult | undefined;
}

const NEUTRAL = (yaw: number, pitch: number): InputFrame => ({
  moveX: 0,
  moveZ: 0,
  jump: false,
  yaw,
  sprint: false,
  aim: false,
  fire: false,
  reload: false,
  pitch,
  transform: false,
});

export function createFormedPlayerSim(deps: FormedPlayerSimDeps): FormedPlayerSim {
  const { world, bounds, registry } = deps;
  const listed = deps.enabledForms;
  const enabledNow = typeof listed === 'function' ? listed : (): readonly FormId[] => listed ?? registry.ids();
  const soldier = registry.spec(SOLDIER_FORM);
  const hz = soldier.ground.fixedStepHz;
  const diveConfig = registry.dive();
  const cooldown: Cooldown | undefined = diveConfig === undefined ? undefined : createCooldown(Math.round(diveConfig.cooldownSeconds * hz));
  const lockTicks = Math.round(registry.transform.lockSeconds * hz);
  const biteConfig = registry.bite();
  const biteCooldown: Cooldown | undefined = biteConfig === undefined ? undefined : createCooldown(Math.round(biteConfig.cooldownSeconds * hz));
  const leapConfig = registry.leap();
  const leapCooldown: Cooldown | undefined = leapConfig === undefined ? undefined : createCooldown(Math.round((leapConfig.cooldownSeconds ?? 0) * hz));

  const locomotions = new Map<FormId, Locomotion>();
  const locomotionOf = (id: FormId, spawn: Vec3): Locomotion => {
    let found = locomotions.get(id);
    if (found === undefined) {
      const spec = registry.spec(id);
      const parts: LocomotionDeps = { world, bounds, spec, spawn, cooldown, biteCooldown, leapCooldown, owner: deps.owner };
      found = spec.locomotion === 'flier' ? createFlier(parts) : createWalker(parts);
      locomotions.set(id, found);
    }
    return found;
  };

  let form: FormId = SOLDIER_FORM;
  let active = locomotionOf(SOLDIER_FORM, deps.spawn);
  let tick = 0;
  let respawns = 0;
  let innerRespawns = active.state.respawns;
  let lockLeft = 0;
  let lastResult: TransformResult | undefined;
  let animal: FormId | undefined;
  let state: PlayerState = Object.freeze({ ...active.state, tick, respawns });

  /** Soldier to the chosen animal and back; without a choice, the next enabled form in the registry's order. */
  const targetOf = (from: FormId): FormId => {
    if (animal === undefined) return registry.next(from, enabledNow());
    return from === SOLDIER_FORM ? animal : SOLDIER_FORM;
  };

  /** Copies the active locomotion's state with this simulation's own continuous tick and respawn count. */
  function publish(): PlayerState {
    const inner = active.state;
    if (inner.respawns !== innerRespawns) {
      respawns += Math.abs(inner.respawns - innerRespawns);
      innerRespawns = inner.respawns;
    }
    state = Object.freeze({ tick, position: inner.position, velocity: inner.velocity, grounded: inner.grounded, respawns });
    return state;
  }

  function transform(): TransformResult {
    const enabled = enabledNow();
    if (enabled.length < 2) return { ok: false, reason: 'disabled' };
    if (lockLeft > 0) return { ok: false, reason: 'locked' };
    const to = targetOf(form);
    if (to === form) return { ok: false, reason: 'disabled' };
    const target = registry.spec(to);
    const feet = state.position;
    if (world.overlapsCapsule(feet, target.ground.capsuleRadius, target.ground.capsuleHeight)) return { ok: false, reason: 'no-room' };
    active.endDive();
    const heading = active.facing.yaw;
    const next = locomotionOf(to, feet);
    next.enter(feet, heading, state.velocity);
    const from = form;
    form = to;
    active = next;
    innerRespawns = active.state.respawns;
    lockLeft = lockTicks;
    return { ok: true, from, to };
  }

  return {
    get state(): PlayerState {
      return state;
    },
    get form(): FormId {
      return form;
    },
    get motion(): string {
      return active.motion;
    },
    get facing(): Facing {
      return active.facing;
    },
    get transforming(): boolean {
      return lockLeft > 0;
    },
    get enabledForms(): readonly FormId[] {
      return enabledNow();
    },
    get animal(): FormId | undefined {
      return animal;
    },
    get nextForm(): FormId {
      return targetOf(form);
    },
    chooseAnimal(id: FormId): boolean {
      if (id === SOLDIER_FORM || !enabledNow().includes(id)) return false;
      animal = id;
      return true;
    },
    diveCooldown: {
      get ticksLeft(): number {
        return cooldown?.ticksLeft ?? 0;
      },
      get ticksTotal(): number {
        return cooldown?.ticksTotal ?? 0;
      },
    },
    get diveActive(): boolean {
      return active.diveActive;
    },
    get jumpCharge(): number | undefined {
      return active.jumpCharge;
    },
    get diveAiming(): boolean {
      return active.diveAiming;
    },
    get diveTarget(): Vec3 | undefined {
      return active.diveTarget;
    },
    biteCooldown: {
      get ticksLeft(): number {
        return biteCooldown?.ticksLeft ?? 0;
      },
      get ticksTotal(): number {
        return biteCooldown?.ticksTotal ?? 0;
      },
    },
    leapCooldown: {
      get ticksLeft(): number {
        return leapCooldown?.ticksLeft ?? 0;
      },
      get ticksTotal(): number {
        return leapCooldown?.ticksTotal ?? 0;
      },
    },
    get biteActive(): boolean {
      return active.biteActive;
    },
    get biteDirection(): Vec3 | undefined {
      return active.biteDirection;
    },
    get biteAim(): number | undefined {
      return active.biteAim;
    },
    endBite(): void {
      active.endBite();
    },
    step(input: InputFrame): PlayerState {
      cooldown?.tick();
      biteCooldown?.tick();
      leapCooldown?.tick();
      if (input.transform) lastResult = transform();
      let frame = input;
      if (lockLeft > 0) {
        lockLeft -= 1;
        frame = NEUTRAL(input.yaw, input.pitch);
      }
      tick += 1;
      active.step(frame);
      return publish();
    },
    endDive(): void {
      active.endDive();
    },
    takeTransformResult(): TransformResult | undefined {
      const result = lastResult;
      lastResult = undefined;
      return result;
    },
    respawn(): PlayerState {
      active.respawn();
      return publish();
    },
    respawnAt(feet: Vec3): PlayerState {
      active.respawnAt(feet);
      return publish();
    },
    placeAt(feet: Vec3, velocity?: Vec3): PlayerState {
      active.enter(feet, active.facing.yaw);
      void velocity;
      return publish();
    },
  };
}
