/** What a character currently is. A key of the form registry in @game2/sim; validated where it enters the game. */
export type FormId = string;

/** The form every character starts in. */
export const SOLDIER_FORM: FormId = 'soldier';

/**
 * Every motion phase a form's simulation can report ('' for a form without phases). Messages from other players are
 * checked against this list, so a body is never asked to play a phase it does not know.
 */
export const MOTION_NAMES: readonly string[] = Object.freeze(['', 'stand', 'walk', 'run', 'takeoff', 'flap', 'glide', 'dive', 'land', 'bite']);
