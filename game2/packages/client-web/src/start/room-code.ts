import { customAlphabet } from 'nanoid';

/** Capital letters and digits that are easy to read aloud: no 0, O, 1, I or L. */
export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 6;
/** Every code also matches the room id pattern of the URL. */
export const ROOM_CODE_PATTERN = /^[2-9A-HJKMNP-Z]{6}$/;

/** A new random room code from the platform's cryptographic random source. */
export const newRoomCode: () => string = customAlphabet(ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH);

/** What the player typed, without spaces and in capital letters. */
export function normalizeRoomCode(text: string): string {
  return text.replace(/\s+/g, '').toUpperCase();
}
