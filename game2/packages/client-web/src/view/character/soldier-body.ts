import { REFERENCE_ACTOR_HEIGHT } from '@game2/sim';
import { Matrix4, Vector3 } from 'three';
import type { ActorBody, BodyFactory, BodyFrame } from './actor-body.js';
import { createAimSolver } from './aim-solver.js';
import { createCharacterAnimator } from './character-animator.js';
import type { CharacterAssets } from './character-assets.js';
import type { RifleAsset } from './rifle-asset.js';
import { createRiflePropInstance } from './rifle-prop.js';

const FLASH_SECONDS = 0.05;

/** The soldier: the Mixamo character with its animations, the rifle in its right hand and the aim solver. */
export function createSoldierBodyFactory(assets: CharacterAssets, rifleAsset?: RifleAsset): BodyFactory {
  return (): ActorBody => {
    const instance = assets.instantiate();
    const animator = createCharacterAnimator(instance.model, assets);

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
    const aim = new Vector3();

    return {
      root: instance.root,
      update({ current, yaw, pitch, deltaSeconds }: BodyFrame): void {
        // The snapshot says how tall the actor is: a remote player's size travels with its state.
        const bodyScale = current.height / REFERENCE_ACTOR_HEIGHT;
        instance.root.scale.setScalar(bodyScale);

        // Velocity relative to the facing direction: forward is (-sin, -cos), right is (cos, -sin).
        const { x: vx, z: vz } = current.velocity;
        const forward = -Math.sin(yaw) * vx - Math.cos(yaw) * vz;
        const right = Math.cos(yaw) * vx - Math.sin(yaw) * vz;
        instance.root.updateWorldMatrix(true, true);
        animator.update(deltaSeconds, { forward, right, grounded: current.grounded, alive: current.alive, firing: current.firing, bodyScale });
        if (current.alive) {
          // Aim line: the direction the actor looks, which is also the direction its bullets go.
          const cosPitch = Math.cos(pitch);
          aim.set(-Math.sin(yaw) * cosPitch, Math.sin(pitch), -Math.cos(yaw) * cosPitch);
          aimSolver.solve(aim);
        }
        rifle.update(deltaSeconds);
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
        instance.root.removeFromParent();
      },
    };
  };
}
