import type { ActorId, ActorSnapshot, FormId } from '@game2/contracts';
import { Group, Vector3 } from 'three';
import type { Object3D } from 'three';
import type { ActorBody, BodyFactory, GroundHeight } from './actor-body.js';
import { createNameplate } from './nameplate.js';
import { createTransformEffect } from './transform-effect.js';

export interface ActorView {
  readonly id: ActorId;
  /** Add this to the scene. Its origin is at the feet. */
  readonly root: Object3D;
  /**
   * Draws the actor between two snapshots. `alpha` is how far the drawn time is from `previous` to `current`.
   * The view reads snapshots only, so it does not matter whether an NPC or a remote player produced them.
   */
  update(previous: ActorSnapshot, current: ActorSnapshot, alpha: number, deltaSeconds: number): void;
  /** Plays the muzzle flash. */
  onShot(): void;
  /** The character's bite has just reached someone. */
  onBiteHit(): void;
  /** Writes the world position of the barrel tip into `out`. Undefined when the body in view has no weapon. */
  muzzleWorld(out: Vector3): Vector3 | undefined;
  /** Builds the bodies that were added to the body map since, so the first change into them does not build one mid-game. */
  prepare(): void;
  dispose(): void;
}

/** The health bar (and the name above it) floats this far above the head, in metres. */
const NAMEPLATE_CLEARANCE = 0.3;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function lerpAngle(a: number, b: number, t: number): number {
  let delta = (b - a) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta < -Math.PI) delta += Math.PI * 2;
  return a + delta * t;
}

export interface ActorViewOptions {
  /** Whether the health bar floats over the character. */
  readonly showHealthBar: boolean;
  /** Length of the change of form, in which the two bodies trade places. */
  readonly effectSeconds?: number;
  /** Name drawn over the character, read every frame. Shown even when the health bar is hidden. */
  readonly label?: () => string;
  /** The ground under a point, for bodies that follow it (see `BodyFrame.groundHeight`). */
  readonly groundHeight?: GroundHeight;
  /** Heading the camera looks along, read every frame (see `BodyFrame.lookYaw`). Only the local player has one. */
  readonly lookYaw?: () => number;
}

interface Holder {
  readonly group: Group;
  readonly body: ActorBody;
}

/**
 * Draws one character. The view places it, turns it to its heading and keeps the name plate. What is drawn comes from
 * a body per form, all made when the character is added and kept hidden until used, so a first change of form does not
 * build a body mid-game: when a snapshot names another form, the bodies trade places during the transform effect.
 */
export function createActorView(id: ActorId, bodies: ReadonlyMap<FormId, BodyFactory>, options: ActorViewOptions = { showHealthBar: true }): ActorView {
  const root = new Group();
  root.name = `actor-${id}`;
  // The character looks along +Z, the simulation's heading 0 looks along -Z. `facing` turns one into the other.
  const facing = new Group();
  root.add(facing);
  const effect = createTransformEffect(options.effectSeconds ?? 0.6);

  // One holder per body factory. The map of bodies may grow after the character is added (the bodies download in the
  // background); until a form's own body is in, the first known body stands in for it, and until there is any, nothing is drawn.
  const holders = new Map<BodyFactory, Holder>();
  let shown: Holder | undefined;
  let shownForm: FormId | undefined;
  let leaving: Holder | undefined;

  const factoryFor = (form: FormId): BodyFactory | undefined => bodies.get(form) ?? bodies.values().next().value;
  const holderOf = (factory: BodyFactory): Holder => {
    const existing = holders.get(factory);
    if (existing !== undefined) return existing;
    const group = new Group();
    const body = factory();
    group.add(body.root);
    group.visible = false;
    facing.add(group);
    const created: Holder = { group, body };
    holders.set(factory, created);
    return created;
  };
  const prepare = (): void => {
    for (const factory of bodies.values()) holderOf(factory);
  };

  // Every known body now, while the character is added, not in the frame of its first change of form.
  prepare();

  const nameplate = createNameplate();
  root.add(nameplate.sprite);

  return {
    id,
    root,
    update(previous, current, alpha, deltaSeconds): void {
      // Do not slide across the map after a respawn.
      const t = previous.respawns === current.respawns ? alpha : 1;
      root.position.set(
        lerp(previous.position.x, current.position.x, t),
        lerp(previous.position.y, current.position.y, t),
        lerp(previous.position.z, current.position.z, t),
      );
      const yaw = lerpAngle(previous.yaw, current.yaw, t);
      const pitch = lerp(previous.pitch, current.pitch, t);
      facing.rotation.y = yaw + Math.PI;
      nameplate.sprite.position.y = current.height + NAMEPLATE_CLEARANCE;

      const factory = factoryFor(current.form);
      const next = factory === undefined ? undefined : holderOf(factory);
      if (next !== undefined && (current.form !== shownForm || next !== shown)) {
        if (shown !== undefined && shown !== next) {
          if (current.form !== shownForm) {
            leaving = shown;
            effect.play();
          } else {
            // The form's own body has just arrived: it replaces the stand-in at once, with no change-of-form effect.
            shown.group.visible = false;
          }
        }
        shown = next;
        shownForm = current.form;
        next.group.visible = true;
        next.group.scale.setScalar(leaving !== undefined ? 0.0001 : 1);
      }
      effect.update(deltaSeconds);
      if (effect.active) {
        if (leaving !== undefined) leaving.group.scale.setScalar(Math.max(0.0001, effect.outScale));
        shown?.group.scale.setScalar(Math.max(0.0001, effect.inScale));
      } else {
        if (leaving !== undefined) {
          leaving.group.visible = false;
          leaving = undefined;
        }
        shown?.group.scale.setScalar(1);
      }

      root.updateMatrixWorld(true);
      shown?.body.update({ previous, current, yaw, pitch, deltaSeconds, ...(options.lookYaw === undefined ? {} : { lookYaw: options.lookYaw() }), ...(options.groundHeight === undefined ? {} : { groundHeight: options.groundHeight }) });

      const label = options.label?.() ?? '';
      nameplate.set({ label, health: current.health, maxHealth: current.maxHealth, showBar: options.showHealthBar });
      nameplate.sprite.visible = current.alive && (options.showHealthBar || label !== '');
    },
    onShot(): void {
      shown?.body.onShot();
    },
    onBiteHit(): void {
      shown?.body.onBiteHit?.();
    },
    muzzleWorld(out: Vector3): Vector3 | undefined {
      return shown?.body.muzzleWorld(out);
    },
    prepare,
    dispose(): void {
      for (const holder of holders.values()) holder.body.dispose();
      holders.clear();
      nameplate.dispose();
      root.removeFromParent();
    },
  };
}
