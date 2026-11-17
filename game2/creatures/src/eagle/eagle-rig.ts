import type { RigSpec } from '../rig/rig-spec';

/**
 * Bone names of "animated EAGLE" (assets/animals/Eagle/scene.gltf), by role.
 *
 * Wing bones are numbered feather chains of a 3ds Max rig and have no readable names. Their roles come from
 * where each bone sits at rest (see scripts/inspect-rig.mjs):
 * - Bone05 is the shoulder, Bone06 the elbow, Bone07 the wrist, Bone08 the knuckle of the hand, Bone09 the wing tip.
 * - Bone16-18 and Bone13-15 are two rows of secondary feathers on the forearm, Bone10-12 the primary feathers
 *   that run out from the wrist, and Bone19-21 the inner feathers next to the body.
 */
export const EAGLE_RIG: RigSpec = {
  unitsPerMetre: 100,
  up: [0, 1, 0],
  centerRole: 'pelvis',
  forward: { from: 'tail', to: 'head' },
  single: {
    pelvis: 'Bip01 Pelvis_023',
    spine: 'Bip01 Spine_044',
    neck: 'Bip01 Neck_022',
    head: 'Bip01 Head_00',
    beak: 'Bone01_047',
    tail: 'Bip01 Tail_045',
    tailMid: 'Bone03_049',
    tailTip: 'Bone04_050',
  },
  paired: {
    thigh: ['Bip01 R Thigh_027', 'Bip01 L Thigh_05'],
    shin: ['Bip01 R Calf_024', 'Bip01 L Calf_02'],
    tarsus: ['Bip01 R HorseLink_026', 'Bip01 L HorseLink_04'],
    foot: ['Bip01 R Foot_025', 'Bip01 L Foot_03'],

    toe0a: ['Bip01 R Toe0_028', 'Bip01 L Toe0_06'],
    toe0b: ['Bip01 R Toe01_029', 'Bip01 L Toe01_07'],
    toe0c: ['Bip01 R Toe02_030', 'Bip01 L Toe02_08'],
    toe1a: ['Bip01 R Toe1_032', 'Bip01 L Toe1_010'],
    toe1b: ['Bip01 R Toe11_033', 'Bip01 L Toe11_011'],
    toe1c: ['Bip01 R Toe12_034', 'Bip01 L Toe12_012'],
    toe2a: ['Bip01 R Toe2_036', 'Bip01 L Toe2_014'],
    toe2b: ['Bip01 R Toe21_037', 'Bip01 L Toe21_015'],
    toe2c: ['Bip01 R Toe22_038', 'Bip01 L Toe22_016'],
    toe3a: ['Bip01 R Toe3_040', 'Bip01 L Toe3_018'],
    toe3b: ['Bip01 R Toe31_041', 'Bip01 L Toe31_019'],
    toe3c: ['Bip01 R Toe32_042', 'Bip01 L Toe32_020'],

    shoulder: ['Bone05_051', 'Bone05(mirrored)_052'],
    elbow: ['Bone06_053', 'Bone06(mirrored)_054'],
    wrist: ['Bone07_055', 'Bone07(mirrored)_056'],
    hand: ['Bone08_057', 'Bone08(mirrored)_058'],
    handTip: ['Bone09_059', 'Bone09(mirrored)_060'],

    primaryA: ['Bone10_061', 'Bone10(mirrored)_062'],
    primaryB: ['Bone11_063', 'Bone11(mirrored)_064'],
    primaryC: ['Bone12_065', 'Bone12(mirrored)_066'],
    secondaryA: ['Bone13_067', 'Bone13(mirrored)_068'],
    secondaryB: ['Bone14_069', 'Bone14(mirrored)_070'],
    secondaryC: ['Bone15_071', 'Bone15(mirrored)_072'],
    coverA: ['Bone16_073', 'Bone16(mirrored)_074'],
    coverB: ['Bone17_075', 'Bone17(mirrored)_076'],
    coverC: ['Bone18_077', 'Bone18(mirrored)_078'],
    innerA: ['Bone19_079', 'Bone19(mirrored)_080'],
    innerB: ['Bone20_081', 'Bone20(mirrored)_082'],
    innerC: ['Bone21_083', 'Bone21(mirrored)_084'],
  },
};
