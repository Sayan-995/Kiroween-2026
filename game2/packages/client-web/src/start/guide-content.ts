import type { KeyId } from './guide-keys.js';

/** Which part of the mouse drawing is lit: the move arrows, or a button. */
export type MousePart = 'move' | 'left' | 'right';

/** One action of a stage: the keys and mouse part that do it, what it does, and the moment the stage's picture plays for it. */
export interface GuideStep {
  readonly keys: readonly KeyId[];
  readonly mouse?: MousePart;
  /** True when the keys are held down rather than tapped (they stay lit instead of being pressed). */
  readonly hold?: boolean;
  readonly title: string;
  readonly text: string;
  /** The scene of the stage picture shown for this step (see `guide-art.ts`). */
  readonly scene: string;
}

/** One stage of the guide: actions of one kind, learned together. */
export interface GuideStage {
  readonly id: string;
  readonly title: string;
  readonly lead: string;
  /** The picture of the stage (see `guide-art.ts`). */
  readonly art: string;
  readonly steps: readonly GuideStep[];
}

/**
 * The guide for new players, in six stages from looking around to playing a match. Every stage teaches up to three
 * actions of one kind, so a new player takes in a few keys at a time. Plain text only.
 */
export const GUIDE_STAGES: readonly GuideStage[] = Object.freeze([
  {
    id: 'look',
    title: 'Look around',
    lead: 'First, take control of the view.',
    art: 'look',
    steps: [
      { keys: [], mouse: 'move', title: 'Mouse', text: 'Click the game to grab the mouse, then move it to look around.', scene: 'look-mouse' },
      { keys: ['Left', 'Right', 'Up', 'Down'], title: 'Arrow keys', text: 'Or turn left and right and tilt up and down with the arrows.', scene: 'look-arrows' },
      { keys: ['Esc'], title: 'Esc', text: 'Frees the mouse pointer again. Press it once more for Settings.', scene: 'look-esc' },
    ],
  },
  {
    id: 'move',
    title: 'Move',
    lead: 'Get around the island on foot.',
    art: 'move',
    steps: [
      { keys: ['W', 'A', 'S', 'D'], title: 'W A S D', text: 'Walk forward, left, back and right.', scene: 'walk' },
      { keys: ['Shift', 'W'], hold: true, title: 'Shift + W', text: 'Hold Shift while walking forward to sprint. You cannot shoot while sprinting.', scene: 'sprint' },
      { keys: ['Space'], title: 'Space', text: 'Jump over rocks and roots.', scene: 'jump' },
    ],
  },
  {
    id: 'fight',
    title: 'Fight',
    lead: 'Your rifle: shoot, aim and reload.',
    art: 'fight',
    steps: [
      { keys: [], mouse: 'left', title: 'Left click', text: 'Fire. Hold it for automatic fire. Head shots hit twice as hard.', scene: 'fire' },
      { keys: [], mouse: 'right', hold: true, title: 'Right click', text: 'Hold to aim down the sights: a closer view and a steadier shot.', scene: 'aim' },
      { keys: ['R'], title: 'R', text: 'Reload. You start with 50 rounds; ammo packs give you 20 more.', scene: 'reload' },
    ],
  },
  {
    id: 'transform',
    title: 'Transform',
    lead: 'The omnitrix turns you into an animal.',
    art: 'transform',
    steps: [
      { keys: ['T'], hold: true, title: 'Hold T', text: 'Opens the omnitrix ring while you hold it. Move the mouse to light an animal, then let go of T to change into it.', scene: 'ring-open' },
      { keys: ['D1', 'D2', 'D3'], title: '1  2  3', text: '1 is the eagle, 2 the snake, 3 Kong. Press one while the ring is open to change at once.', scene: 'ring-pick' },
      { keys: ['Esc'], title: 'Esc', text: 'Closes the ring without a change. As an animal, T turns you back into the soldier.', scene: 'ring-back' },
    ],
  },
  {
    id: 'animals',
    title: 'Animal powers',
    lead: 'Each animal moves and attacks its own way.',
    art: 'animals',
    steps: [
      { keys: ['Space', 'Shift'], mouse: 'left', hold: true, title: 'Eagle', text: 'Space takes off, Shift glides. In the air, hold left click to place the dive marker: turn with the mouse and push it up or down to move it, let go to dive there and strike everyone close to it.', scene: 'eagle' },
      { keys: [], mouse: 'left', hold: true, title: 'Snake', text: 'Hold left click, turn with the mouse and push it up or down to move the bite ring, keep moving with W A S D, let go to strike. The venom keeps hurting.', scene: 'snake' },
      { keys: [], mouse: 'left', hold: true, title: 'Kong', text: 'Hold left click to aim the leap: turn with the mouse and push it up or down to move the landing ring, keep moving with W A S D, let go to leap and slam the ground.', scene: 'kong' },
    ],
  },
  {
    id: 'match',
    title: 'In a match',
    lead: 'Play with friends in a room.',
    art: 'match',
    steps: [
      { keys: ['Tab'], hold: true, title: 'Tab', text: 'Hold Tab to see the scores. The most kills when the 10 minutes are up wins.', scene: 'scores' },
      { keys: [], title: 'Health and ammo', text: 'Health kits (+25) and ammo packs are yours alone. They lie closer the more you need them; walk into one.', scene: 'pickups' },
      { keys: [], title: 'Next game', text: 'When the time is up the host can start a new game in the same room for everyone.', scene: 'rematch' },
    ],
  },
]);
