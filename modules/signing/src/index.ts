import { ed25519 } from "@noble/curves/ed25519";
import { bytesToHex, hexToBytes, randomBytes } from "@noble/curves/utils";
import { ErrorCodes } from "@syncengine/contracts";
import type { Action, Middleware, Module, SignedAction, VerifyStep } from "@syncengine/contracts";

export const PACKAGE_NAME = "@syncengine/signing";

/** Signature algorithm name recorded in the log header. */
export const SIGNATURE_ALGORITHM = "ed25519";

/** Port: turns an action into the exact bytes that get signed. Injected by the host. */
export interface ActionEncoder {
  encode(action: Action): Uint8Array;
}

/** Port: a signature algorithm over raw bytes. Keys and signatures are lowercase hex. */
export interface SignatureScheme {
  readonly name: string;
  /** Creates a new private key (hex). `random` supplies entropy and defaults to the platform source. */
  generatePrivateKey(random?: (length: number) => Uint8Array): string;
  /** Derives the public key (hex) from a private key (hex). */
  publicKeyOf(privateKey: string): string;
  sign(message: Uint8Array, privateKey: string): string;
  verify(signature: string, message: Uint8Array, publicKey: string): boolean;
}

/** A private key with its public key. The public key doubles as the key id. */
export interface KeyPair {
  readonly privateKey: string;
  readonly publicKey: string;
}

/** Signs actions and fills the signature slots of a `SignedAction`. */
export interface ActionSigner {
  readonly algorithm: string;
  /** Identifier of the signing key, written to `SignedAction.publicKey`. */
  readonly keyId: string;
  sign(action: Action): SignedAction;
}

const HEX = /^[0-9a-f]+$/;

function checkHex(label: string, value: string, bytes: number): void {
  if (value.length !== bytes * 2 || !HEX.test(value)) {
    throw new RangeError(`${label} must be ${bytes} bytes of lowercase hex`);
  }
}

/** Ed25519 scheme backed by an audited library. */
export function createEd25519Scheme(): SignatureScheme {
  return {
    name: SIGNATURE_ALGORITHM,
    generatePrivateKey(random = randomBytes) {
      return bytesToHex(seed(random));
    },
    publicKeyOf(privateKey) {
      checkHex("private key", privateKey, 32);
      return bytesToHex(ed25519.getPublicKey(hexToBytes(privateKey)));
    },
    sign(message, privateKey) {
      checkHex("private key", privateKey, 32);
      return bytesToHex(ed25519.sign(message, hexToBytes(privateKey)));
    },
    verify(signature, message, publicKey) {
      if (!isHex(signature, 64) || !isHex(publicKey, 32)) return false;
      try {
        return ed25519.verify(hexToBytes(signature), message, hexToBytes(publicKey));
      } catch {
        return false;
      }
    },
  };
}

function seed(random: (length: number) => Uint8Array): Uint8Array {
  const bytes = random(32);
  if (bytes.length !== 32) throw new RangeError("random source must return 32 bytes");
  return bytes;
}

function isHex(value: string, bytes: number): boolean {
  return value.length === bytes * 2 && HEX.test(value);
}

/** Generates a new key pair. */
export function generateKeyPair(
  scheme: SignatureScheme,
  random?: (length: number) => Uint8Array,
): KeyPair {
  const privateKey = scheme.generatePrivateKey(random);
  return { privateKey, publicKey: scheme.publicKeyOf(privateKey) };
}

/** Imports a key pair from a private key (hex), deriving the public key. */
export function importKeyPair(scheme: SignatureScheme, privateKey: string): KeyPair {
  return { privateKey, publicKey: scheme.publicKeyOf(privateKey) };
}

/** Key id of a public key: the key itself, validated and normalised to lowercase hex. */
export function keyIdOf(publicKey: string): string {
  const id = publicKey.toLowerCase();
  checkHex("public key", id, 32);
  return id;
}

/** Creates a signer for one key pair. The signer holds no state beyond its inputs. */
export function createActionSigner(
  scheme: SignatureScheme,
  encoder: ActionEncoder,
  keys: KeyPair,
): ActionSigner {
  const keyId = keyIdOf(keys.publicKey);
  if (scheme.publicKeyOf(keys.privateKey) !== keyId) {
    throw new RangeError("public key does not match private key");
  }
  return {
    algorithm: scheme.name,
    keyId,
    sign(action) {
      const signature = scheme.sign(encoder.encode(action), keys.privateKey);
      return { action, signature, publicKey: keyId };
    },
  };
}

/** Why a signed action failed verification. */
export type SignatureFault = "missing" | "unknown-key" | "mismatch";

/** Optional policy for which keys may sign for which actor. */
export interface VerifyOptions {
  /** Returns the key id allowed to sign for `actor`, or undefined when any valid key is accepted. */
  readonly keyFor?: (actor: string) => string | undefined;
}

/** Checks one signed action. Resolves to `undefined` when valid, otherwise the fault. */
export function checkSignedAction(
  scheme: SignatureScheme,
  encoder: ActionEncoder,
  signed: SignedAction,
  options: VerifyOptions = {},
): SignatureFault | undefined {
  const { signature, publicKey } = signed;
  if (signature === undefined || publicKey === undefined) return "missing";
  const expected = options.keyFor?.(signed.action.actor);
  if (expected !== undefined && expected.toLowerCase() !== publicKey.toLowerCase()) return "unknown-key";
  return scheme.verify(signature, encoder.encode(signed.action), publicKey.toLowerCase()) ? undefined : "mismatch";
}

/** True when the action carries a valid signature. */
export function verifySignedAction(
  scheme: SignatureScheme,
  encoder: ActionEncoder,
  signed: SignedAction,
  options: VerifyOptions = {},
): boolean {
  return checkSignedAction(scheme, encoder, signed, options) === undefined;
}

/** Rejects actions without a valid signature before they are sequenced. Rejections are never logged. */
export function createSignatureMiddleware(
  scheme: SignatureScheme,
  encoder: ActionEncoder,
  options: VerifyOptions = {},
): Middleware {
  return {
    async handle(env, _ctx, next) {
      const fault = checkSignedAction(scheme, encoder, env, options);
      if (fault === undefined) return next();
      return {
        ok: false,
        code: ErrorCodes.BAD_SIGNATURE,
        message: `signature check failed: ${fault}`,
        details: { fault },
      };
    },
  };
}

/** Options for the log verify step. */
export interface SignatureStepOptions extends VerifyOptions {
  /** Treat entries without a signature as valid (for logs written before signing was enabled). */
  readonly allowUnsigned?: boolean;
}

/** Verify step: every signed entry in the log must carry a valid signature. */
export function createSignatureVerifyStep(
  scheme: SignatureScheme,
  encoder: ActionEncoder,
  options: SignatureStepOptions = {},
): VerifyStep {
  return {
    name: "signatures",
    async run(ctx) {
      for await (const entry of ctx.entries()) {
        const fault = checkSignedAction(scheme, encoder, entry.signedAction, options);
        if (fault === undefined || (fault === "missing" && options.allowUnsigned)) continue;
        return { failedAtSeq: entry.seq, reason: `signature check failed: ${fault}` };
      }
      return undefined;
    },
  };
}

/** Module that rejects bad signatures at the gateway pipeline and adds the signature verify step. */
export function createSigningModule(
  scheme: SignatureScheme,
  encoder: ActionEncoder,
  options: SignatureStepOptions = {},
): Module {
  return {
    name: "signing",
    install(host) {
      host.use(createSignatureMiddleware(scheme, encoder, options));
      host.verifyStep(createSignatureVerifyStep(scheme, encoder, options));
    },
  };
}
