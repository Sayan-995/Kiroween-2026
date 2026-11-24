import { Matrix4, PropertyBinding, Quaternion, Vector3 } from 'three';
import type { Object3D } from 'three';

/** Farthest the head turns toward the view, to each side (radians). */
const MAX_TURN = (70 * Math.PI) / 180;
/** A view turned farther round than this is looking back: the head faces ahead again. */
const LOOK_BACK = (110 * Math.PI) / 180;
/** Seconds the head takes to follow the view. */
const FOLLOW_SECONDS = 0.15;

function wrapAngle(angle: number): number {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** How far the head turns for a view turned `offset` radians from the body (left positive): clamped to the side, ahead when looking back. */
export function headTurnTarget(offset: number): number {
  const a = wrapAngle(offset);
  if (Math.abs(a) > LOOK_BACK) return 0;
  return Math.max(-MAX_TURN, Math.min(MAX_TURN, a));
}

export interface HeadLook {
  /**
   * Turns the neck and head toward the view. Call it after the animation was applied. `offset` is how far the view is
   * turned from the body's heading, left positive; undefined (a character someone else controls) eases the head back ahead.
   */
  update(offset: number | undefined, deltaSeconds: number): void;
}

interface Touched {
  readonly bone: Object3D;
  readonly baseQuaternion: Quaternion;
  readonly basePosition: Vector3;
  readonly writtenQuaternion: Quaternion;
  readonly writtenPosition: Vector3;
}

/**
 * `boneNames` turn about the world's up axis, from the body toward the head, sharing the turn. `counterName` is a child
 * bone that keeps its pose in the world, for a rig whose body hangs below the head (the snake), so only the head turns.
 */
export function createHeadLook(model: Object3D, boneNames: readonly string[], counterName?: string): HeadLook {
  const find = (name: string): Object3D | undefined => model.getObjectByName(PropertyBinding.sanitizeNodeName(name));
  const bones = boneNames.map(find).filter((bone): bone is Object3D => bone?.parent != null);
  const counter = counterName === undefined ? undefined : find(counterName);
  const touched: Touched[] = [...bones, ...(counter?.parent == null ? [] : [counter])].map((bone) => ({
    bone,
    baseQuaternion: new Quaternion(),
    basePosition: new Vector3(),
    writtenQuaternion: new Quaternion(),
    writtenPosition: new Vector3(),
  }));
  const up = new Vector3(0, 1, 0);
  const turn = new Quaternion();
  const parentWorld = new Quaternion();
  const boneWorld = new Quaternion();
  const counterWorld = new Matrix4();
  const local = new Matrix4();
  const scale = new Vector3();
  let angle = 0;
  let wrote = false;

  // A bone that no clip animates keeps what was written last frame: put it back, so the turn does not add up.
  const restoreUnanimated = (): void => {
    if (!wrote) return;
    for (const t of touched) {
      if (t.bone.quaternion.equals(t.writtenQuaternion)) t.bone.quaternion.copy(t.baseQuaternion);
      if (t.bone.position.equals(t.writtenPosition)) t.bone.position.copy(t.basePosition);
    }
    wrote = false;
  };

  return {
    update(offset, deltaSeconds): void {
      if (bones.length === 0) return;
      restoreUnanimated();
      const target = offset === undefined ? 0 : headTurnTarget(offset);
      angle += (target - angle) * (deltaSeconds <= 0 ? 0 : 1 - Math.exp(-deltaSeconds / FOLLOW_SECONDS));
      if (target === 0 && Math.abs(angle) < 1e-4) {
        angle = 0;
        return;
      }
      for (const t of touched) {
        t.baseQuaternion.copy(t.bone.quaternion);
        t.basePosition.copy(t.bone.position);
      }
      if (counter !== undefined) {
        counter.updateWorldMatrix(true, false);
        counterWorld.copy(counter.matrixWorld);
      }
      turn.setFromAxisAngle(up, angle / bones.length);
      for (const bone of bones) {
        bone.parent?.getWorldQuaternion(parentWorld);
        bone.getWorldQuaternion(boneWorld);
        bone.quaternion.copy(parentWorld.invert().multiply(boneWorld.premultiply(turn)));
      }
      if (counter?.parent != null) {
        counter.parent.updateWorldMatrix(true, false);
        local.copy(counter.parent.matrixWorld).invert().multiply(counterWorld);
        local.decompose(counter.position, counter.quaternion, scale);
      }
      for (const t of touched) {
        t.writtenQuaternion.copy(t.bone.quaternion);
        t.writtenPosition.copy(t.bone.position);
      }
      wrote = true;
    },
  };
}
