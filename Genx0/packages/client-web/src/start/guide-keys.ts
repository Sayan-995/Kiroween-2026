/**
 * The keyboard picture of the player guide and where its keys are. The picture is `public/guide/keyboard.jpg` (a copy of
 * `assets/images/keyboard.jpg`, 625 by 350 pixels); the boxes below are measured on it, in its own pixels, so the lit
 * keys of the guide sit exactly on the keys of the picture at any size.
 */
export const GUIDE_KEYBOARD_URL = '/guide/keyboard.jpg';
export const KEYBOARD_PICTURE = Object.freeze({ width: 625, height: 350 });
/** The part of the picture the guide shows: the keyboard itself, without the white around it. */
export const KEYBOARD_VIEW = Object.freeze({ x: 47, y: 97, width: 516, height: 177, corner: 16 });

export type KeyId = 'Esc' | 'D1' | 'D2' | 'D3' | 'Tab' | 'W' | 'A' | 'S' | 'D' | 'R' | 'T' | 'Shift' | 'Space' | 'Up' | 'Down' | 'Left' | 'Right';

/** One key: its box in picture pixels, and the name shown in the guide's text. */
export interface KeyBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly label: string;
}

const box = (x1: number, y1: number, x2: number, y2: number, label: string): KeyBox => Object.freeze({ x: x1, y: y1, width: x2 - x1, height: y2 - y1, label });

export const KEY_BOXES: Readonly<Record<KeyId, KeyBox>> = Object.freeze({
  Esc: box(62, 110, 77, 126, 'Esc'),
  D1: box(84, 148, 99, 164, '1'),
  D2: box(107, 148, 122, 164, '2'),
  D3: box(129, 148, 145, 164, '3'),
  Tab: box(63, 170, 85, 186, 'Tab'),
  W: box(115, 170, 131, 186, 'W'),
  R: box(158, 170, 173, 186, 'R'),
  T: box(179, 170, 194, 186, 'T'),
  A: box(103, 192, 119, 208, 'A'),
  S: box(124, 192, 141, 208, 'S'),
  D: box(146, 192, 162, 208, 'D'),
  Shift: box(64, 213, 108, 229, 'Shift'),
  Space: box(146, 234, 246, 251, 'Space'),
  Up: box(417, 213, 432, 228, '\u2191'),
  Left: box(394, 234, 409, 250, '\u2190'),
  Down: box(416, 234, 432, 250, '\u2193'),
  Right: box(438, 234, 453, 250, '\u2192'),
});
