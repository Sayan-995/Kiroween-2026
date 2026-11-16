import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { Hasher } from '../../ports/hasher.js';

/** Hasher adapter over the audited @noble/hashes SHA-256. */
export function createNobleHasher(): Hasher {
  return { sha256Hex: (text) => bytesToHex(sha256(utf8ToBytes(text))) };
}
