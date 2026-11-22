import { Matrix4, type Object3D, PropertyBinding, Quaternion, Vector3 } from 'three';
import type { Pose } from './pose';
import { type RigSpec, sideRole } from './rig-spec';

/** One bone of the skeleton, with its rest pose measured once when the rig is bound. */
export interface RigBone {
  readonly role: string;
  readonly node: Object3D;
  readonly restLocalPosition: Vector3;
  readonly restLocalQuaternion: Quaternion;
  /** Position and orientation in the space of the loaded scene. */
  readonly restPosition: Vector3;
  readonly restQuaternion: Quaternion;
  /** Orientation of the parent bone and the scale of the parent chain, in the same space. */
  readonly parentQuaternion: Quaternion;
  readonly parentScale: number;
}

/** What a pose asks of one bone, as values for the bone's own local transform. */
export interface SolvedBone {
  readonly bone: RigBone;
  readonly quaternion: Quaternion;
  readonly position: Vector3;
}

export type SolvedPose = readonly SolvedBone[];

/**
 * A skeleton read once at rest: the roles of its bones, the creature's own frame (right, up, back) and
 * the maths that turns a pose written in that frame into local bone transforms.
 *
 * The rig is read-only after binding. It writes to the skeleton only inside `measure`, which restores the rest pose.
 */
export class CreatureRig {
  readonly roles: readonly string[];
  /** Turns a vector written in the creature's frame (X right, Y up, Z back) into the space of the loaded scene. */
  readonly bodyQuaternion: Quaternion;
  readonly up: Vector3;
  /** Where the creature's origin sits in the loaded scene: below the centre bone, on the ground plane (y = 0 in scene space). */
  readonly anchor: Vector3;

  private constructor(
    readonly root: Object3D,
    readonly spec: RigSpec,
    private readonly bones: ReadonlyMap<string, RigBone>,
    private readonly parents: ReadonlyMap<string, string>,
    bodyQuaternion: Quaternion,
    up: Vector3,
    anchor: Vector3,
  ) {
    this.roles = [...bones.keys()];
    this.bodyQuaternion = bodyQuaternion;
    this.up = up;
    this.anchor = anchor;
  }

  /** Binds a spec to a loaded skeleton that is still in its rest pose. */
  static bind(root: Object3D, spec: RigSpec): CreatureRig {
    root.updateWorldMatrix(true, true);
    const toRoot = root.matrixWorld.clone().invert();
    const measure = (role: string, name: string): RigBone => measureBone(root, toRoot, role, name);

    const measured = new Map<string, RigBone>();
    for (const [role, name] of Object.entries(spec.single)) measured.set(role, measure(role, name));

    const center = measured.get(spec.centerRole);
    const from = measured.get(spec.forward.from);
    const to = measured.get(spec.forward.to);
    if (!center || !from || !to) throw new Error('The rig spec must list its center and forward roles under "single".');

    const up = new Vector3(...spec.up).normalize();
    const forward = to.restPosition.clone().sub(from.restPosition);
    forward.addScaledVector(up, -forward.dot(up));
    if (forward.lengthSq() < 1e-12) throw new Error('The forward direction of the rig is parallel to its up direction.');
    forward.normalize();
    const right = new Vector3().crossVectors(forward, up);
    const back = forward.clone().negate();
    const bodyQuaternion = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, up, back));

    for (const [role, [a, b]] of Object.entries(spec.paired)) {
      const boneA = measure(role, a);
      const boneB = measure(role, b);
      const lateralA = boneA.restPosition.clone().sub(center.restPosition).dot(right);
      const lateralB = boneB.restPosition.clone().sub(center.restPosition).dot(right);
      if (!(lateralA * lateralB < 0)) {
        throw new Error(`The two bones of "${role}" must sit on opposite sides of the "${spec.centerRole}" bone.`);
      }
      const [rightBone, leftBone] = lateralA > 0 ? [boneA, boneB] : [boneB, boneA];
      measured.set(sideRole(role, 'R'), { ...rightBone, role: sideRole(role, 'R') });
      measured.set(sideRole(role, 'L'), { ...leftBone, role: sideRole(role, 'L') });
    }

    const roleOfNode = new Map<Object3D, string>();
    for (const bone of measured.values()) roleOfNode.set(bone.node, bone.role);
    const parents = new Map<string, string>();
    for (const bone of measured.values()) {
      for (let ancestor = bone.node.parent; ancestor; ancestor = ancestor.parent) {
        const parentRole = roleOfNode.get(ancestor);
        if (parentRole !== undefined) {
          parents.set(bone.role, parentRole);
          break;
        }
      }
    }

    const anchor = new Vector3(center.restPosition.x, 0, center.restPosition.z);
    return new CreatureRig(root, spec, measured, parents, bodyQuaternion, up, anchor);
  }

  /** The nearest ancestor bone that has a role, or undefined for the top of the skeleton. */
  parentRole(role: string): string | undefined {
    return this.parents.get(role);
  }

  /** Unit direction from one bone to another at rest, written in the creature's frame (X right, Y up, Z back). */
  restDirection(from: string, to: string): Vector3 {
    return this.bone(to)
      .restPosition.clone()
      .sub(this.bone(from).restPosition)
      .applyQuaternion(this.bodyQuaternion.clone().invert())
      .normalize();
  }

  bone(role: string): RigBone {
    const bone = this.bones.get(role);
    if (!bone) throw new Error(`The rig has no bone for the role "${role}".`);
    return bone;
  }

  hasRole(role: string): boolean {
    return this.bones.has(role);
  }

  get center(): RigBone {
    return this.bone(this.spec.centerRole);
  }

  /** Height of the centre bone above the ground plane at rest, in metres. */
  get restHeightMetres(): number {
    return this.center.restPosition.dot(this.up) / this.spec.unitsPerMetre;
  }

  /**
   * Local transforms for every bone that give the pose. Bones the pose does not mention keep their rest transform,
   * so every solved pose covers the whole skeleton and clips can blend with each other.
   * `rootLiftUnits` moves the centre bone straight up, in rig units, after the pose's own height is applied.
   */
  solve(pose: Pose, rootLiftUnits = 0): SolvedPose {
    const unit = this.spec.unitsPerMetre;
    const bodyInverse = this.bodyQuaternion.clone().invert();
    const solved: SolvedBone[] = [];
    for (const bone of this.bones.values()) {
      const delta = pose.rotationOf(bone.role);
      const worldDelta = delta
        ? this.bodyQuaternion.clone().multiply(delta).multiply(bodyInverse)
        : new Quaternion();
      const parentInverse = bone.parentQuaternion.clone().invert();
      const quaternion = parentInverse.clone().multiply(worldDelta).multiply(bone.restQuaternion);

      const worldShift = new Vector3();
      const offset = pose.offsetOf(bone.role);
      if (offset) worldShift.copy(offset).multiplyScalar(unit).applyQuaternion(this.bodyQuaternion);
      if (bone === this.center) {
        const height = pose.rootHeight;
        const lift = (height === undefined ? 0 : height * unit - bone.restPosition.dot(this.up)) + rootLiftUnits;
        worldShift.addScaledVector(this.up, lift);
      }
      const position = bone.restLocalPosition
        .clone()
        .add(worldShift.applyQuaternion(parentInverse).multiplyScalar(1 / bone.parentScale));
      solved.push({ bone, quaternion, position });
    }
    return solved;
  }

  /**
   * Height of the lowest of the given bones above the ground plane for a solved pose, in rig units.
   * It poses the skeleton to measure and puts the rest pose back before it returns.
   */
  lowestPoint(solved: SolvedPose, roles: readonly string[]): number {
    return Math.min(...this.heightsOf(solved, roles));
  }

  /** Height of the highest of the given bones above the ground plane for a solved pose, in rig units. */
  highestPoint(solved: SolvedPose, roles: readonly string[]): number {
    return Math.max(...this.heightsOf(solved, roles));
  }

  private heightsOf(solved: SolvedPose, roles: readonly string[]): number[] {
    this.applySolved(solved);
    this.root.updateWorldMatrix(true, true);
    const toRoot = this.root.matrixWorld.clone().invert();
    const scratch = new Vector3();
    const heights = roles.map((role) => {
      const node = this.bone(role).node;
      scratch.setFromMatrixPosition(new Matrix4().multiplyMatrices(toRoot, node.matrixWorld));
      return scratch.dot(this.up);
    });
    this.applyRest();
    return heights;
  }

  /** Sets the skeleton to a solved pose. Playing clips through a mixer does the same every frame. */
  applySolved(solved: SolvedPose): void {
    for (const { bone, quaternion, position } of solved) {
      bone.node.quaternion.copy(quaternion);
      bone.node.position.copy(position);
    }
  }

  applyRest(): void {
    for (const bone of this.bones.values()) {
      bone.node.quaternion.copy(bone.restLocalQuaternion);
      bone.node.position.copy(bone.restLocalPosition);
    }
    this.root.updateWorldMatrix(true, true);
  }
}

function measureBone(root: Object3D, toRoot: Matrix4, role: string, name: string): RigBone {
  const node = root.getObjectByName(PropertyBinding.sanitizeNodeName(name));
  if (!node) throw new Error(`Bone "${name}" (role "${role}") is not in the skeleton.`);
  const position = new Vector3();
  const quaternion = new Quaternion();
  new Matrix4().multiplyMatrices(toRoot, node.matrixWorld).decompose(position, quaternion, new Vector3());

  const parentQuaternion = new Quaternion();
  const parentScale = new Vector3(1, 1, 1);
  if (node.parent) {
    new Matrix4().multiplyMatrices(toRoot, node.parent.matrixWorld).decompose(new Vector3(), parentQuaternion, parentScale);
  }
  return {
    role,
    node,
    restLocalPosition: node.position.clone(),
    restLocalQuaternion: node.quaternion.clone(),
    restPosition: position,
    restQuaternion: quaternion,
    parentQuaternion,
    parentScale: parentScale.x,
  };
}
