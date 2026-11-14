import canonicalize from 'canonicalize';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export function stateHash(state: unknown): string {
  const json = canonicalize(state);
  if (json === undefined) throw new Error('State cannot be canonicalized');
  return bytesToHex(sha256(utf8ToBytes(json)));
}

export function sha256Bytes(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}
