import type { ActorId, ActorSnapshot } from '@game2/contracts';
import { REFERENCE_ACTOR_HEIGHT } from '@game2/sim';
import { Group, Matrix4, Vector3 } from 'three';
import type { Object3D } from 'three';
import { createAimSolver } from './aim-solver.js';
import { createCharacterAnimator } from './character-animator.js';
import type { CharacterAnimator } from './character-animator.js';
import type { CharacterAssets } from './character-assets.js';
import { createNameplate } from './nameplate.js';
import type { RifleAsset } from './rifle-asset.js';
import { createRiflePropInstance } from './rifle-prop.js';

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
  /** Writes the world position of the barrel tip into `out`. */
  muzzleWorld(out: Vector3): Vector3;
  dispose(): void;
}

/** The health bar floats this far above the head, in metres. */
const NAMEPLATE_CLEARANCE = 0.3;
const FLASH_SECONDS = 0.05;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function lerpAngle(a: number, b: number, t: number): number {
  let delta = (b - a) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta < -Math.PI) delta += Math.PI * 2;
  return a + delta * t;
}

/** Draws one character. `rifleAsset` is the model of its weapon; without it a plain box rifle is used. */
export interface ActorViewOptions {
  /** Whether the health bar floats over the character. */
  readonly showHealthBar: boolean;
}

export function createActorView(id: ActorId, assets: CharacterAssets, rifleAsset?: RifleAsset, options: ActorViewOptions = { showHealthBar: true }): ActorView {
  const instance = assets.instantiate();
  const root = new Group();
  root.name = `actor-${id}`;
  // The character looks along +Z, the simulation's heading 0 looks along -Z. `facing` turns one into the other.
  const facing = new Group();
  facing.add(instance.root);
  root.add(facing);

  const animator: CharacterAnimator = createCharacterAnimator(instance.model, assets);

  // The soldier model has no weapon: put one in the right hand. The hand bone is scaled with the model, so scale back,
  // which leaves the rifle in metres for a character of the reference height (and larger for a taller one).
  const rifle = rifleAsset?.instantiate() ?? createRiflePropInstance();
  const hand = instance.model.getObjectByName('mixamorigRightHand');
  const inverseScale = 1 / assets.scale;
  rifle.root.scale.setScalar(inverseScale);
  const grip = assets.manifest.rifleGrip;
  rifle.root.position.set(grip.position[0] * inverseScale, grip.position[1] * inverseScale, grip.position[2] * inverseScale);
  const { x: axisX, y: axisY, z: axisZ } = grip.axes;
  rifle.root.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(...axisX), new Vector3(...axisY), new Vector3(...axisZ)));
  (hand ?? instance.model).add(rifle.root);
  const aimSolver = createAimSolver(instance.model, rifle.root);

  const nameplate = createNameplate();
  root.add(nameplate.sprite);
  const aim = new Vector3();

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
      // The snapshot says how tall the actor is: a remote player's size travels with its state.
      const bodyScale = current.height / REFERENCE_ACTOR_HEIGHT;
      instance.root.scale.setScalar(bodyScale);
      nameplate.sprite.position.y = current.height + NAMEPLATE_CLEARANCE;

      // Velocity relative to the facing direction: forward is (-sin, -cos), right is (cos, -sin).
      const { x: vx, z: vz } = current.velocity;
      const forward = -Math.sin(yaw) * vx - Math.cos(yaw) * vz;
      const right = Math.cos(yaw) * vx - Math.sin(yaw) * vz;
      root.updateMatrixWorld(true);
      animator.update(deltaSeconds, { forward, right, grounded: current.grounded, alive: current.alive, firing: current.firing, bodyScale });
      if (current.alive) {
        // Aim line: the direction the actor looks, which is also the direction its bullets go.
        const cosPitch = Math.cos(pitch);
        aim.set(-Math.sin(yaw) * cosPitch, Math.sin(pitch), -Math.cos(yaw) * cosPitch);
        aimSolver.solve(aim);
      }
      rifle.update(deltaSeconds);

      nameplate.set(current.health, current.maxHealth);
      nameplate.sprite.visible = options.showHealthBar && current.alive;
    },
    onShot(): void {
      rifle.flash(FLASH_SECONDS);
    },
    muzzleWorld(out: Vector3): Vector3 {
      return rifle.muzzle.getWorldPosition(out);
    },
    dispose(): void {
      animator.dispose();
      rifle.dispose();
      nameplate.dispose();
      root.removeFromParent();
    },
  };
}
