import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import type { Object3D } from 'three';

/** One kit to draw: where its bottom rests and whether it is there now. */
export interface KitPlacement {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly shown: boolean;
}

export interface HealthKitsView {
  /** Add this to the scene. */
  readonly root: Object3D;
  /** Places, shows and hides the kits. Kits no longer in the list are hidden. */
  set(kits: readonly KitPlacement[]): void;
  /** Turns and bobs the kits, so they catch the eye. `seconds` is a running clock. */
  update(seconds: number): void;
  dispose(): void;
}

const SIZE = 0.45;
/** The kit floats this high above the ground and bobs this much. */
const LIFT = 0.45;
const BOB = 0.08;
const TURN_PER_SECOND = 1.2;

/**
 * Health kits: a white case with a red cross on every side, floating and turning above the ground. One geometry and
 * two materials for all of them; the materials glow a little, so a kit is seen in the shade of the trees.
 */
export function createHealthKitsView(): HealthKitsView {
  const root = new Group();
  root.name = 'health-kits';
  const caseGeometry = new BoxGeometry(SIZE, SIZE * 0.7, SIZE);
  const barGeometry = new BoxGeometry(SIZE * 0.62, SIZE * 0.18, SIZE * 1.02);
  const white = new MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.5, emissive: 0x404040 });
  const red = new MeshStandardMaterial({ color: 0xd8141c, roughness: 0.45, emissive: 0x5a0408 });
  const kits = new Map<number, Group>();

  const make = (): Group => {
    const kit = new Group();
    kit.add(new Mesh(caseGeometry, white));
    // The cross on the front and back, and turned for the sides and the top.
    const across = new Mesh(barGeometry, red);
    const up = new Mesh(barGeometry, red);
    up.rotation.z = Math.PI / 2;
    const sideA = new Mesh(barGeometry, red);
    sideA.rotation.y = Math.PI / 2;
    const sideB = new Mesh(barGeometry, red);
    sideB.rotation.set(0, Math.PI / 2, Math.PI / 2);
    kit.add(across, up, sideA, sideB);
    for (const child of kit.children) child.castShadow = true;
    root.add(kit);
    return kit;
  };

  return {
    root,
    set(list) {
      const seen = new Set<number>();
      for (const placement of list) {
        seen.add(placement.id);
        let kit = kits.get(placement.id);
        if (kit === undefined) {
          kit = make();
          kits.set(placement.id, kit);
        }
        kit.visible = placement.shown;
        kit.userData['baseY'] = placement.y + LIFT;
        kit.position.set(placement.x, placement.y + LIFT, placement.z);
      }
      for (const [id, kit] of kits) if (!seen.has(id)) kit.visible = false;
    },
    update(seconds) {
      for (const [id, kit] of kits) {
        if (!kit.visible) continue;
        kit.rotation.y = seconds * TURN_PER_SECOND + id;
        kit.position.y = (kit.userData['baseY'] as number) + Math.sin(seconds * 2 + id) * BOB;
      }
    },
    dispose() {
      caseGeometry.dispose();
      barGeometry.dispose();
      white.dispose();
      red.dispose();
      root.removeFromParent();
    },
  };
}
