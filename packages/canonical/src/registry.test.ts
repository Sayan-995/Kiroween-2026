import { describe, expect, it } from "vitest";
import {
  HashAlgorithmRegistry,
  HashRegistryError,
  canonicalize,
  createDefaultHashRegistry,
  createSha256,
  hashCanonical,
  hashCanonicalHex,
  sha256,
  toHex,
} from "./index.js";

const ascii = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));

describe("sha256", () => {
  it("matches known vectors", () => {
    expect(toHex(sha256(new Uint8Array()))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(toHex(sha256(ascii("abc")))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(toHex(sha256(ascii("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")))).toBe(
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    );
  });

  it("handles padding boundaries (55, 56, 64 bytes) and million-a", () => {
    expect(toHex(sha256(ascii("a".repeat(55))))).toBe("9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318");
    expect(toHex(sha256(ascii("a".repeat(56))))).toBe("b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a");
    expect(toHex(sha256(ascii("a".repeat(64))))).toBe("ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb");
    expect(toHex(sha256(ascii("a".repeat(1_000_000))))).toBe(
      "cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0",
    );
  });
});

describe("HashAlgorithmRegistry", () => {
  it("default registry resolves sha-256", () => {
    const reg = createDefaultHashRegistry();
    expect(reg.names()).toEqual(["sha-256"]);
    expect(reg.has("sha-256")).toBe(true);
    expect(reg.get("sha-256").name).toBe("sha-256");
  });

  it("throws a defined error for unknown names", () => {
    const reg = createDefaultHashRegistry();
    expect(reg.has("md5")).toBe(false);
    try {
      reg.get("md5");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(HashRegistryError);
      expect((e as HashRegistryError).code).toBe("UNKNOWN_ALGORITHM");
      expect((e as HashRegistryError).algorithm).toBe("md5");
    }
  });

  it("rejects duplicate registration", () => {
    const reg = createDefaultHashRegistry();
    expect(() => reg.register(createSha256())).toThrow(HashRegistryError);
    try {
      reg.register(createSha256());
    } catch (e) {
      expect((e as HashRegistryError).code).toBe("DUPLICATE_ALGORITHM");
    }
  });

  it("isolates state between registries", () => {
    const a = createDefaultHashRegistry();
    const b = new HashAlgorithmRegistry();
    a.register({ name: "xor1", digest: (x) => Uint8Array.of(x.reduce((p, q) => p ^ q, 0)) });
    expect(b.names()).toEqual([]);
    expect(createDefaultHashRegistry().names()).toEqual(["sha-256"]);
  });
});

describe("hashCanonical", () => {
  it("equals digest of canonicalize and ignores key order", () => {
    const alg = createSha256();
    const v = { b: [1, 2], a: "x" };
    expect(hashCanonical(alg, v)).toEqual(alg.digest(canonicalize(v)));
    expect(hashCanonicalHex(alg, v)).toBe(hashCanonicalHex(alg, { a: "x", b: [1, 2] }));
    expect(hashCanonicalHex(alg, v)).toHaveLength(64);
  });
});

describe("toHex", () => {
  it("encodes lowercase, zero padded", () => {
    expect(toHex(Uint8Array.of(0, 15, 16, 255))).toBe("000f10ff");
  });
});
