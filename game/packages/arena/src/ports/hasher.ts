/** Port for the SHA-256 digest used by the ArenaConfig hash. */
export interface Hasher {
  /** SHA-256 of the UTF-8 bytes of `text`, as lowercase hexadecimal text. */
  sha256Hex(text: string): string;
}
