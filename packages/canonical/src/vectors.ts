/**
 * Published canonicalization test vectors (format v1: RFC 8785 JCS over safe integers).
 * Expected canonical strings are hand-written; expected SHA-256 hex values were produced
 * independently with a platform crypto library, not with this package. Other
 * implementations can reuse these vectors to prove byte-for-byte compatibility.
 */
import type { CanonicalizeErrorCode, CanonicalValue } from "./jcs.js";

export interface CanonicalVector {
  readonly name: string;
  readonly input: CanonicalValue;
  /** Expected canonical JSON text (its UTF-8 bytes are what gets hashed). */
  readonly canonical: string;
  /** Expected lowercase hex SHA-256 of the canonical UTF-8 bytes. */
  readonly sha256: string;
}

export interface RejectionVector {
  readonly name: string;
  readonly build: () => unknown;
  readonly code: CanonicalizeErrorCode;
}

export const CANONICAL_VECTORS_VERSION = 1;

export const canonicalVectors: readonly CanonicalVector[] = [
  {
    name: "null",
    input: null,
    canonical: 'null',
    sha256: "74234e98afe7498fb5daf1f36ac2d78acc339464f950703b8c019892f982b90b",
  },
  {
    name: "true",
    input: true,
    canonical: 'true',
    sha256: "b5bea41b6c623f7c09f1bf24dcae58ebab3c0cdd90ad966bc43a45b44867e12b",
  },
  {
    name: "false",
    input: false,
    canonical: 'false',
    sha256: "fcbcf165908dd18a9e49f7ff27810176db8e9f63b4352213741664245224f8aa",
  },
  {
    name: "zero",
    input: 0,
    canonical: '0',
    sha256: "5feceb66ffc86f38d952786c6d696c79c2dbc239dd4e91b46729d73a27fb57e9",
  },
  {
    name: "negative zero",
    input: -0,
    canonical: '0',
    sha256: "5feceb66ffc86f38d952786c6d696c79c2dbc239dd4e91b46729d73a27fb57e9",
  },
  {
    name: "integer",
    input: 42,
    canonical: '42',
    sha256: "73475cb40a568e8da8a045ced110137e159f890ac4da883b6b17dc651b3a8049",
  },
  {
    name: "negative integer",
    input: -7,
    canonical: '-7',
    sha256: "a770d3270c9dcdedf12ed9fd70444f7c8a95c26cae3cae9bd867499090a2f14b",
  },
  {
    name: "max safe integer",
    input: 9007199254740991,
    canonical: '9007199254740991',
    sha256: "f40b423c2dd95ff2b2f027e22208f438cf7242862e5e746860e697308c9add26",
  },
  {
    name: "min safe integer",
    input: -9007199254740991,
    canonical: '-9007199254740991',
    sha256: "4c933a456bb8f2e9894b2d0b26480439cd72d52fb8a27cbf8fd7f323f22c7815",
  },
  {
    name: "empty string",
    input: "",
    canonical: '""',
    sha256: "12ae32cb1ec02d01eda3581b127c1fee3b0dc53572ed6baf239721a03d82e126",
  },
  {
    name: "empty object",
    input: {},
    canonical: '{}',
    sha256: "44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a",
  },
  {
    name: "empty array",
    input: [],
    canonical: '[]',
    sha256: "4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945",
  },
  {
    name: "nested empty containers",
    input: { b: [], a: {} },
    canonical: '{"a":{},"b":[]}',
    sha256: "aeeba1e56a144077f89e26c930dad7cf933e9383cfb8e33ddff618233b29be76",
  },
  {
    name: "key ordering",
    input: { b: 2, a: 1, aa: 3, "": 0 },
    canonical: '{"":0,"a":1,"aa":3,"b":2}',
    sha256: "599d33cb825cf4779040b7782c90a0b3312378b0b0856a3f3e4f8edfe99cdb8f",
  },
  {
    name: "RFC 8785 UTF-16 key order",
    input: { "\u20ac": "Euro", "\r": "CR", "\ufb33": "Hebrew", "1": "one", "\ud83d\ude00": "emoji", "\u0080": "ctl", "\u00f6": "o" },
    canonical: '{"\\r":"CR","1":"one","\u0080":"ctl","\u00f6":"o","\u20ac":"Euro","\ud83d\ude00":"emoji","\ufb33":"Hebrew"}',
    sha256: "29ffeadc5e4a9a90bc58cf15cdb05208c58c72e9c8ab37ffd0b317b2506aa9d3",
  },
  {
    name: "surrogate pair sorts before U+FB33",
    input: { "\ufb33": 1, "\ud83d\ude00": 2 },
    canonical: '{"\ud83d\ude00":2,"\ufb33":1}',
    sha256: "ec4e7d8c2963caa38dccc3d42693719ac9c6ecd783891b583d333565620ac2be",
  },
  {
    name: "short escapes",
    input: 'a"b\\c\n\t\b\f\r',
    canonical: '"a\\"b\\\\c\\n\\t\\b\\f\\r"',
    sha256: "3837bcd6062a676b285c0fb4249cc22911af97e415c605f9fa05ac24bf8f6bff",
  },
  {
    name: "control escapes",
    input: "\u0001\u001f",
    canonical: '"\\u0001\\u001f"',
    sha256: "f815f96679a091ead4c530e4c613290cf48dd890f519c2ebc07adc3dcc596641",
  },
  {
    name: "no escape for slash and non-ASCII",
    input: "/<>\u00e9\u20ac\ud83d\ude00",
    canonical: '"/<>\u00e9\u20ac\ud83d\ude00"',
    sha256: "649e220ecda743b1b6d60eecd9b33857f08ea90e5cdff6276d3096adb5ef09a2",
  },
  {
    name: "lone surrogate escaped",
    input: "\ud800",
    canonical: '"\\ud800"',
    sha256: "8c0c59dd0d275aadcd462a5fe12eb352cbdfeaf961eae4f85a4660521df7d2f5",
  },
  {
    name: "nested mixed",
    input: { z: [1, { y: null, x: [true, false] }], a: { c: "s", b: -1 } },
    canonical: '{"a":{"b":-1,"c":"s"},"z":[1,{"x":[true,false],"y":null}]}',
    sha256: "52c33af69cf083757d048a2a4c173ebf63983ebbe4cd4b05387705e533853fd4",
  },
  {
    name: "array order preserved",
    input: [3, 1, 2, "b", "a"],
    canonical: '[3,1,2,"b","a"]',
    sha256: "50300122e6fdfef79ecb31e0447247453c80bc9fd0c146af68c052638f73572c",
  },
];

const circular: Record<string, unknown> = {};
circular["self"] = circular;

export const rejectionVectors: readonly RejectionVector[] = [
  { name: "NaN", build: () => NaN, code: "NON_FINITE_NUMBER" },
  { name: "Infinity", build: () => Infinity, code: "NON_FINITE_NUMBER" },
  { name: "-Infinity", build: () => -Infinity, code: "NON_FINITE_NUMBER" },
  { name: "fraction", build: () => 1.5, code: "NOT_SAFE_INTEGER" },
  { name: "2^53", build: () => 2 ** 53, code: "NOT_SAFE_INTEGER" },
  { name: "-(2^53)", build: () => -(2 ** 53), code: "NOT_SAFE_INTEGER" },
  { name: "undefined", build: () => undefined, code: "UNSUPPORTED_TYPE" },
  { name: "bigint", build: () => 1n, code: "UNSUPPORTED_TYPE" },
  { name: "function", build: () => () => 1, code: "UNSUPPORTED_TYPE" },
  { name: "undefined member", build: () => ({ a: undefined }), code: "UNSUPPORTED_TYPE" },
  { name: "Date instance", build: () => new Date(0), code: "UNSUPPORTED_VALUE" },
  { name: "sparse array", build: () => {
      const a: unknown[] = [1];
      a[2] = 3;
      return a;
    }, code: "UNSUPPORTED_VALUE" },
  { name: "circular reference", build: () => circular, code: "CIRCULAR_REFERENCE" },
];
