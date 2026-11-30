/**
 * Which clip of the weapon file plays for each action. Clip names are matched exactly or by the part after "|"
 * (the file names them "Armature|Take" and so on). `null` means no clip.
 *
 * Clips in assets/Fpp_Fbx/source/HandWithGloves.fbx: Take (draw, 0.83 s), Shoot (0.42 s), Reload (5.63 s), Watch (5.0 s),
 * Hide (holster, 0.83 s), Idle (a single 0.04 s pose). The file has no walk or sprint clip.
 */
export interface ViewmodelAnimations {
  readonly draw: string | null;
  readonly shoot: string | null;
  readonly reload: string | null;
  /** Played when sprinting starts. `null` lowers the weapon with a code-driven pose instead. */
  readonly sprintStart: string | null;
  /** Played when sprinting ends. */
  readonly sprintEnd: string | null;
}

export const DEFAULT_VIEWMODEL_ANIMATIONS: ViewmodelAnimations = Object.freeze({
  draw: 'Take',
  shoot: 'Shoot',
  reload: 'Reload',
  sprintStart: null,
  sprintEnd: null,
});
