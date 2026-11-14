/**
 * How the first-person rifle file (assets/Fpp_Fbx/source/HandWithGloves.fbx, "Animated Assault Rifle") is fixed up and placed.
 * The values were measured in the browser; see the notes in game2/README.md.
 */
export interface ViewmodelPlacement {
  /** Uniform scale of the whole file, so that the arms are a few decimetres from the weapon camera. */
  readonly modelScale: number;
  /** Rifle body first, then the meshes parented to it (magazine, trigger). */
  readonly rifleMeshes: readonly string[];
  /** The rig has a camera bone and a camera target bone. The view sits at the camera bone and looks at the target. */
  readonly cameraBone: string;
  readonly cameraTargetBone: string;
  /** The bone the rifle body is bound to. The muzzle flash is attached to it. */
  readonly rifleBone: string;
  /** Nodes that are not part of the weapon view: rig helper shapes and a built-in crosshair quad. */
  readonly hiddenNodes: readonly string[];
  /** Extra offset of the whole weapon in view space (metres, the view looks along -Z). */
  readonly offset: readonly [number, number, number];
  /** Muzzle flash size relative to the rifle length. */
  readonly flashSizeOfRifle: number;
  /** The view aims this far (in rifle lengths) to the left of the muzzle, so the rifle sits on the right. */
  readonly aimRight: number;
  /** The view aims this far (in rifle lengths) above the muzzle, so the rifle sits low. */
  readonly aimAbove: number;
  /**
   * PBR texture files (in the textures folder) per FBX material name. The FBX only links the base colour,
   * so these replace its shiny Phong materials with standard ones.
   */
  readonly materials: Readonly<Record<string, ViewmodelMaterialMaps>>;
}

export interface ViewmodelMaterialMaps {
  readonly normal?: string;
  readonly metalness?: string;
  readonly roughness?: string;
}

export const VIEWMODEL_PLACEMENT: ViewmodelPlacement = Object.freeze({
  modelScale: 0.0001,
  rifleMeshes: ['BARREL', 'BARREL001', 'BARREL002'],
  cameraBone: 'camera',
  cameraTargetBone: 'camera_target',
  rifleBone: 'Base',
  hiddenNodes: ['shape_pose', 'shape_sphere', 'shape_circle', 'shape_circle2', 'shape_plane', 'shape_finger', 'crosshair'],
  // A small push forward and down; more than a few centimetres shows the open ends of the sleeves.
  offset: [0, -0.005, -0.02] as const,
  flashSizeOfRifle: 0.35,
  aimRight: 0.06,
  aimAbove: 0.08,
  materials: {
    M16A3: { normal: 'm16_M16A3_Normal.png', metalness: 'm16_M16A3_Metallic.png', roughness: 'm16_M16A3_Roughness.png' },
    glove_hardknuckle: {
      normal: 'glove_hardknuckle_Normal_OpenGL.png',
      metalness: 'glove_hardknuckle_Metallic.png',
      roughness: 'glove_hardknuckle_Roughness.png',
    },
    sleeve_st6_generalist: { normal: 'sleeve_st6_generalist_Normal_OpenGL.png' },
  },
});
