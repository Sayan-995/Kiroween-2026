import { SHA256_NAME, createSha256, toHex, canonicalize } from "@syncengine/canonical";
import { LOG_FORMAT_VERSION } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { HeaderError, assertSupportedFormat, createHeader, hashHeader } from "./index.js";

const sha = createSha256();
const base = { appId: "app", appVersion: 3, hashAlgorithm: sha };

describe("createHeader", () => {
  it("stamps the format version and names the hash algorithm", () => {
    expect(createHeader(base)).toEqual({
      appId: "app",
      appVersion: 3,
      formatVersion: LOG_FORMAT_VERSION,
      hashAlgorithm: SHA256_NAME,
    });
  });

  it("records signature algorithm and seed commitment when given", () => {
    const h = createHeader({ ...base, signatureAlgorithm: "ed25519", seedCommitment: "abc" });
    expect(h.signatureAlgorithm).toBe("ed25519");
    expect(h.seedCommitment).toBe("abc");
  });

  it("omits absent optional fields", () => {
    expect(Object.keys(createHeader(base))).not.toContain("seedCommitment");
    expect(Object.keys(createHeader(base))).not.toContain("signatureAlgorithm");
  });

  it("rejects invalid input with defined codes", () => {
    const code = (f: () => unknown): string => {
      try {
        f();
      } catch (e) {
        return (e as HeaderError).code;
      }
      return "none";
    };
    expect(code(() => createHeader({ ...base, appId: "" }))).toBe("INVALID_APP_ID");
    expect(code(() => createHeader({ ...base, appVersion: -1 }))).toBe("INVALID_APP_VERSION");
    expect(code(() => createHeader({ ...base, appVersion: 1.5 }))).toBe("INVALID_APP_VERSION");
    expect(code(() => createHeader({ ...base, seedCommitment: "" }))).toBe("INVALID_FIELD");
  });
});

describe("hashHeader", () => {
  it("is the hash of the canonical header and is deterministic", () => {
    const h = createHeader(base);
    expect(hashHeader(sha, h)).toBe(toHex(sha.digest(canonicalize({ ...h }))));
    expect(hashHeader(sha, h)).toBe(hashHeader(sha, createHeader(base)));
  });

  it("changes when any header field changes", () => {
    const a = hashHeader(sha, createHeader(base));
    expect(hashHeader(sha, createHeader({ ...base, appVersion: 4 }))).not.toBe(a);
    expect(hashHeader(sha, createHeader({ ...base, seedCommitment: "x" }))).not.toBe(a);
  });
});

describe("assertSupportedFormat", () => {
  it("accepts the current version and refuses others", () => {
    const h = createHeader(base);
    expect(() => assertSupportedFormat(h)).not.toThrow();
    expect(() => assertSupportedFormat({ ...h, formatVersion: "999" })).toThrow(HeaderError);
  });
});
