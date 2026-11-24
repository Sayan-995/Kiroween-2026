import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial } from 'three';
import type { Object3D } from 'three';
import type { KitPlacement } from './health-kits.js';

export interface AmmoPacksView {
  /** Add this to the scene. */
  readonly root: Object3D;
  /** Places, shows and hides the packs. Packs no longer in the list are hidden. */
  set(packs: readonly KitPlacement[]): void;
  /** Turns and bobs the packs, so they catch the eye. `seconds` is a running clock. */
  update(seconds: number): void;
  dispose(): void;
}

const WIDTH = 0.5;
const HEIGHT = 0.3;
const DEPTH = 0.32;
/** The pack floats this high above the ground and bobs this much. */
const LIFT = 0.45;
const BOB = 0.08;
const TURN_PER_SECOND = 1.2;

/**
 * Ammo packs: an olive ammo can with a yellow band and three brass rounds on its lid, floating and turning above the
 * ground like the health kits. One set of geometries and materials for all of them; they glow a little, so a pack is
 * seen in the shade of the trees.
 */
export function createAmmoPacksView(): AmmoPacksView {
  const root = new Group();
  root.name = 'ammo-packs';
  const caseGeometry = new BoxGeometry(WIDTH, HEIGHT, DEPTH);
  const bandGeometry = new BoxGeometry(WIDTH * 1.02, HEIGHT * 0.22, DEPTH * 1.02);
  const roundGeometry = new CylinderGeometry(0.03, 0.03, 0.16, 10);
  const olive = new MeshStandardMaterial({ color: 0x4f5a2a, roughness: 0.6, emissive: 0x1a1f08 });
  const yellow = new MeshStandardMaterial({ color: 0xf2c230, roughness: 0.45, emissive: 0x4a3600 });
  const brass = new MeshStandardMaterial({ color: 0xd9a441, roughness: 0.3, metalness: 0.8, emissive: 0x3a2400 });
  const packs = new Map<number, Group>();

  const make = (): Group => {
    const pack = new Group();
    pack.add(new Mesh(caseGeometry, olive), new Mesh(bandGeometry, yellow));
    for (let i = -1; i <= 1; i += 1) {
      const round = new Mesh(roundGeometry, brass);
      round.position.set(i * 0.1, HEIGHT / 2 + 0.08, 0);
      pack.add(round);
    }
    for (const child of pack.children) child.castShadow = true;
    root.add(pack);
    return pack;
  };

  return {
    root,
    set(list) {
      const seen = new Set<number>();
      for (const placement of list) {
        seen.add(placement.id);
        let pack = packs.get(placement.id);
        if (pack === undefined) {
          pack = make();
          packs.set(placement.id, pack);
        }
        pack.visible = placement.shown;
        pack.userData['baseY'] = placement.y + LIFT;
        pack.position.set(placement.x, placement.y + LIFT, placement.z);
      }
      for (const [id, pack] of packs) if (!seen.has(id)) pack.visible = false;
    },
    update(seconds) {
      for (const [id, pack] of packs) {
        if (!pack.visible) continue;
        pack.rotation.y = seconds * TURN_PER_SECOND + id * 1.7;
        pack.position.y = (pack.userData['baseY'] as number) + Math.sin(seconds * 2 + id * 1.7) * BOB;
      }
    },
    dispose() {
      caseGeometry.dispose();
      bandGeometry.dispose();
      roundGeometry.dispose();
      olive.dispose();
      yellow.dispose();
      brass.dispose();
      root.removeFromParent();
    },
  };
}
