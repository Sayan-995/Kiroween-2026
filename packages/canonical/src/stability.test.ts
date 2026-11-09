import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CanonicalizeError, canonicalize } from "./jcs.js";
import type { CanonicalValue } from "./jcs.js";
import { createDefaultHashRegistry, hashCanonicalHex, toHex } from "./registry.js";
import { SHA256_NAME, sha256 } from "./sha256.js";
import { canonicalVectors, rejectionVectors } from "./vectors.js";

const decode = (b: Uint8Array): string => Buffer.from(b).toString("utf8");
const sha = createDefaultHashRegistry().get(SHA256_NAME);

describe("published vectors", () => {
  it.each(canonicalVectors.map((v) => [v.name, v] as const))("%s", (_n, v) => {
    const bytes = canonicalize(v.input);
    expect(decode(bytes)).toBe(v.canonical);
    expect(toHex(sha256(bytes))).toBe(v.sha256);
    expect(hashCanonicalHex(sha, v.input)).toBe(v.sha256);
    // Guard the data file itself against drift using the platform's SHA-256.
    expect(createHash("sha256").update(v.canonical, "utf8").digest("hex")).toBe(v.sha256);
  });

  it.each(rejectionVectors.map((v) => [v.name, v] as const))("rejects %s", (_n, v) => {
    let caught: unknown;
    try {
      canonicalize(v.build() as CanonicalValue);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(CanonicalizeError);
    expect((caught as CanonicalizeError).code).toBe(v.code);
  });
});

/** Seeded mulberry32 PRNG: deterministic, no Math.random or clock. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHABET = ["a", "b", "Z", "0", "\u00e9", "\u20ac", "\ud83d\ude00", "\ufb33", "\n", '"', "\\", "\u0001"];

function genString(r: () => number): string {
  let s = "";
  for (let n = Math.floor(r() * 5); n > 0; n--) s += ALPHABET[Math.floor(r() * ALPHABET.length)];
  return s;
}

function genValue(r: () => number, depth: number): CanonicalValue {
  const k = Math.floor(r() * (depth > 3 ? 4 : 6));
  switch (k) {
    case 0:
      return null;
    case 1:
      return r() < 0.5;
    case 2:
      return Math.floor((r() - 0.5) * 2 * Number.MAX_SAFE_INTEGER);
    case 3:
      return genString(r);
    case 4:
      return Array.from({ length: Math.floor(r() * 4) }, () => genValue(r, depth + 1));
    default: {
      const o: Record<string, CanonicalValue> = {};
      for (let n = Math.floor(r() * 5); n > 0; n--) o[genString(r)] = genValue(r, depth + 1);
      return o;
    }
  }
}

/** Rebuilds `v` with object keys inserted in a seeded shuffled order. */
function shuffleKeys(v: CanonicalValue, r: () => number): CanonicalValue {
  if (Array.isArray(v)) return v.map((x: CanonicalValue) => shuffleKeys(x, r));
  if (v !== null && typeof v === "object") {
    const obj = v as { readonly [k: string]: CanonicalValue };
    const keys = Object.keys(obj);
    for (let i = keys.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [keys[i], keys[j]] = [keys[j] as string, keys[i] as string];
    }
    const out: Record<string, CanonicalValue> = {};
    for (const key of keys) out[key] = shuffleKeys(obj[key] as CanonicalValue, r);
    return out;
  }
  return v;
}

describe("cross-run stability", () => {
  it("every insertion-order permutation of keys gives identical bytes and hash", () => {
    const keys = ["b", "a", "\u20ac", "\ud83d\ude00", "1", ""];
    const perms = (xs: string[]): string[][] =>
      xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
    const hashes = new Set<string>();
    for (const p of perms(keys)) {
      const o: Record<string, CanonicalValue> = {};
      p.forEach((k, i) => (o[k] = { n: i < 0 ? 0 : keys.indexOf(k) }));
      hashes.add(hashCanonicalHex(sha, o));
    }
    expect(hashes.size).toBe(1);
  });

  it("repeated runs and a fresh registry give the same hash", () => {
    const v = canonicalVectors[canonicalVectors.length - 2]!;
    const first = hashCanonicalHex(sha, v.input);
    for (let i = 0; i < 5; i++) {
      expect(hashCanonicalHex(createDefaultHashRegistry().get(SHA256_NAME), v.input)).toBe(first);
    }
    expect(first).toBe(v.sha256);
  });

  it("random nested values: shuffled keys, JSON round-trip and re-canonicalization are stable", () => {
    const r = rng(0xc0ffee);
    for (let i = 0; i < 300; i++) {
      const value = genValue(r, 0);
      const bytes = canonicalize(value);
      const text = decode(bytes);
      expect(canonicalize(shuffleKeys(value, r))).toEqual(bytes);
      expect(hashCanonicalHex(sha, value)).toBe(createHash("sha256").update(bytes).digest("hex"));
      const reparsed = JSON.parse(text) as CanonicalValue;
      expect(decode(canonicalize(reparsed))).toBe(text);
    }
  });
});
