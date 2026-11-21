/** Client-side settings for the first-person view. Movement and weapon rules live in the simulation. */
export interface ClientOptions {
  /** URL prefix of the prepared assets. */
  readonly assetBase: string;
  /** Height of the eyes above the feet in metres. */
  readonly eyeHeight: number;
  readonly fovDeg: number;
  /** Extra field of view while sprinting. */
  readonly sprintFovBonusDeg: number;
  /** Field of view of the weapon layer, which is drawn on top of the world. */
  readonly viewmodelFovDeg: number;
  /** World field of view while aiming down the sights (75 to 50 is about 1.6 times zoom). */
  readonly aimFovDeg: number;
  /** Weapon layer field of view while aiming, so the sights look a little closer. */
  readonly aimViewmodelFovDeg: number;
  readonly lookSensitivity: number;
  readonly pitchLimitDeg: number;
  /** Upward camera kick per shot, in radians. */
  readonly recoilPitchRad: number;
  /** Longest distance a shot can reach, in metres. */
  readonly shotRange: number;
  /** Loudness of all sounds, from 0 (silent) to 1. The M key mutes. */
  readonly masterVolume: number;
  /** Load the GPU-compressed (KTX2) textures when the GPU supports them. False always loads the plain pictures (for comparing). */
  readonly compressedTextures: boolean;
  /** Load the meshopt-compressed glTF models (smaller downloads). False always loads the uncompressed models (for comparing). */
  readonly compressedMeshes: boolean;
}

export const DEFAULT_CLIENT_OPTIONS: ClientOptions = Object.freeze({
  assetBase: '/assets',
  eyeHeight: 1.62,
  fovDeg: 75,
  sprintFovBonusDeg: 8,
  viewmodelFovDeg: 70,
  aimFovDeg: 50,
  aimViewmodelFovDeg: 60,
  lookSensitivity: 0.0022,
  pitchLimitDeg: 85,
  recoilPitchRad: 0.012,
  shotRange: 300,
  masterVolume: 0.8,
  compressedTextures: true,
  compressedMeshes: true,
});

/** Returns a list of problems, empty when the options are usable. */
export function validateClientOptions(options: ClientOptions): readonly string[] {
  const problems: string[] = [];
  const positive: ReadonlyArray<readonly [keyof ClientOptions, number]> = [
    ['eyeHeight', options.eyeHeight],
    ['fovDeg', options.fovDeg],
    ['viewmodelFovDeg', options.viewmodelFovDeg],
    ['aimFovDeg', options.aimFovDeg],
    ['aimViewmodelFovDeg', options.aimViewmodelFovDeg],
    ['lookSensitivity', options.lookSensitivity],
    ['pitchLimitDeg', options.pitchLimitDeg],
    ['shotRange', options.shotRange],
  ];
  for (const [key, value] of positive) {
    if (!Number.isFinite(value) || value <= 0) problems.push(`${key} must be a number greater than 0`);
  }
  if (!Number.isFinite(options.sprintFovBonusDeg) || options.sprintFovBonusDeg < 0) problems.push('sprintFovBonusDeg must be 0 or more');
  if (!Number.isFinite(options.recoilPitchRad) || options.recoilPitchRad < 0) problems.push('recoilPitchRad must be 0 or more');
  if (!Number.isFinite(options.masterVolume) || options.masterVolume < 0 || options.masterVolume > 1) problems.push('masterVolume must be between 0 and 1');
  if (options.pitchLimitDeg >= 90) problems.push('pitchLimitDeg must be less than 90');
  if (options.aimFovDeg > options.fovDeg) problems.push('aimFovDeg must be at most fovDeg');
  return problems;
}
