import { Quaternion, Vector3 } from 'three';
import type { Bone, Object3D } from 'three';

export interface AimSolver {
  /**
   * Turns the spine so that the rifle's barrel points along `direction` (a world-space unit vector).
   * Call it after the animation was applied. Whatever the clip does with the arms, the barrel ends up on the aim line,
   * so the muzzle flash, the trail and the shot all agree.
   */
  solve(direction: Vector3): void;
}

/** Bones that share the correction, from the hips up. The last one finishes whatever the others left. */
const SPINE_BONES: readonly string[] = ['mixamorigSpine', 'mixamorigSpine1', 'mixamorigSpine2'];
/** Largest correction in radians. A clip is never so far off that more is needed, and it keeps the twist natural. */
const MAX_CORRECTION = 1.1;

/**
 * `barrelAxis` is the direction of the barrel in the rifle's own space (+Z for every rifle prop),
 * `rifle` the object that carries the rifle.
 */
export function createAimSolver(model: Object3D, rifle: Object3D, barrelAxis: Vector3 = new Vector3(0, 0, 1)): AimSolver {
  const bones = SPINE_BONES.map((name) => model.getObjectByName(name)).filter((bone): bone is Bone => bone !== undefined && (bone as Bone).isBone === true);
  const barrel = new Vector3();
  const correction = new Quaternion();
  const identity = new Quaternion();
  const parentWorld = new Quaternion();
  const boneWorld = new Quaternion();

  return {
    solve(direction: Vector3): void {
      if (bones.length === 0) return;
      model.updateWorldMatrix(true, true);
      for (let i = 0; i < bones.length; i += 1) {
        const bone = bones[i];
        if (bone === undefined || bone.parent === null) continue;
        barrel.copy(barrelAxis).transformDirection(rifle.matrixWorld);
        correction.setFromUnitVectors(barrel, direction);
        // Spread what is left over the bones that remain: a third, then half, then all of it.
        const share = 1 / (bones.length - i);
        const angle = correction.angleTo(identity);
        if (angle > MAX_CORRECTION) correction.slerp(identity, 1 - MAX_CORRECTION / angle);
        correction.slerp(identity, 1 - share);
        bone.parent.getWorldQuaternion(parentWorld);
        bone.getWorldQuaternion(boneWorld);
        boneWorld.premultiply(correction);
        bone.quaternion.copy(parentWorld.invert().multiply(boneWorld));
        bone.updateMatrixWorld(true);
      }
    },
  };
}
