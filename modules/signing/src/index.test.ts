import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { createSha256 } from "@syncengine/canonical";
import { ErrorCodes } from "@syncengine/contracts";
import type { Action, AppDefinition, ConnectionId, LogEntry, RoomId, Schema, SignedAction } from "@syncengine/contracts";
import { createGateway } from "@syncengine/gateway";
import { createServer } from "@syncengine/rooms";
import { createMemoryLogStore } from "@syncengine/store";
import { FakeClock, FakeTransport } from "@syncengine/test-kit";
import { decodeMessage, encodeMessage } from "@syncengine/transport";
import {
  SIGNATURE_ALGORITHM,
  createActionSigner,
  checkSignedAction,
  createEd25519Scheme,
  createSignatureVerifyStep,
  createSigningModule,
  generateKeyPair,
  importKeyPair,
  keyIdOf,
  verifySignedAction,
  type ActionEncoder,
} from "./index.js";

const scheme = createEd25519Scheme();
const encoder: ActionEncoder = {
  encode: (a) => new TextEncoder().encode(JSON.stringify([a.type, a.payload, a.actionId, a.baseSeq, a.actor])),
};
const fixedRandom = (n: number): Uint8Array => new Uint8Array(n).fill(7);
const action = (payload: unknown): Action => ({
  type: "inc",
  payload,
  actionId: "a1",
  baseSeq: 0,
  actor: "alice",
});

describe("key handling", () => {
  it("generates deterministic keys from an injected random source", () => {
    const a = generateKeyPair(scheme, fixedRandom);
    const b = generateKeyPair(scheme, fixedRandom);
    expect(a).toEqual(b);
    expect(a.privateKey).toBe("07".repeat(32));
    expect(a.publicKey).toMatch(/^[0-9a-f]{64}$/);
  });

  it("generates distinct keys from the default source", () => {
    expect(generateKeyPair(scheme).privateKey).not.toBe(generateKeyPair(scheme).privateKey);
  });

  it("imports a private key and derives the same public key", () => {
    const k = generateKeyPair(scheme, fixedRandom);
    expect(importKeyPair(scheme, k.privateKey)).toEqual(k);
  });

  it("rejects malformed keys", () => {
    expect(() => importKeyPair(scheme, "zz")).toThrow(RangeError);
    expect(() => keyIdOf("abcd")).toThrow(RangeError);
    expect(() => generateKeyPair(scheme, () => new Uint8Array(5))).toThrow(RangeError);
  });

  it("normalises key ids to lowercase", () => {
    const { publicKey } = generateKeyPair(scheme, fixedRandom);
    expect(keyIdOf(publicKey.toUpperCase())).toBe(publicKey);
  });
});

describe("entry signing", () => {
  const keys = generateKeyPair(scheme, fixedRandom);
  const signer = createActionSigner(scheme, encoder, keys);

  it("fills signature and public key and keeps the action", () => {
    const signed = signer.sign(action({ by: 1 }));
    expect(signer.algorithm).toBe(SIGNATURE_ALGORITHM);
    expect(signed.action).toEqual(action({ by: 1 }));
    expect(signed.publicKey).toBe(keys.publicKey);
    expect(signed.signature).toMatch(/^[0-9a-f]{128}$/);
  });

  it("signs deterministically", () => {
    expect(signer.sign(action(1))).toEqual(signer.sign(action(1)));
  });

  it("refuses a mismatched key pair", () => {
    const other = generateKeyPair(scheme);
    expect(() => createActionSigner(scheme, encoder, { privateKey: keys.privateKey, publicKey: other.publicKey })).toThrow(RangeError);
  });

  it("produces signatures the scheme verifies, and only for the signed bytes", () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (a, b) => {
        const signed = signer.sign(action(a));
        const sig = signed.signature ?? "";
        expect(scheme.verify(sig, encoder.encode(signed.action), keys.publicKey)).toBe(true);
        expect(scheme.verify(sig, encoder.encode(action(b)), keys.publicKey)).toBe(a === b);
      }),
    );
  });

  it("returns false for malformed or foreign signatures", () => {
    const signed = signer.sign(action(1));
    const bytes = encoder.encode(signed.action);
    expect(scheme.verify("nothex", bytes, keys.publicKey)).toBe(false);
    expect(scheme.verify(signed.signature ?? "", bytes, generateKeyPair(scheme).publicKey)).toBe(false);
  });
});

describe("signature verification", () => {
  const keys = generateKeyPair(scheme, fixedRandom);
  const signer = createActionSigner(scheme, encoder, keys);

  it("accepts valid signatures and flags missing, tampered and foreign ones", () => {
    const signed = signer.sign(action(1));
    expect(verifySignedAction(scheme, encoder, signed)).toBe(true);
    expect(checkSignedAction(scheme, encoder, { action: action(1) })).toBe("missing");
    expect(checkSignedAction(scheme, encoder, { ...signed, action: action(2) })).toBe("mismatch");
    const other = generateKeyPair(scheme);
    expect(checkSignedAction(scheme, encoder, { ...signed, publicKey: other.publicKey })).toBe("mismatch");
  });

  it("enforces an actor-to-key binding when configured", () => {
    const signed = signer.sign(action(1));
    const bound = (key: string) => ({ keyFor: () => key });
    expect(verifySignedAction(scheme, encoder, signed, bound(keys.publicKey))).toBe(true);
    expect(checkSignedAction(scheme, encoder, signed, bound(generateKeyPair(scheme).publicKey))).toBe("unknown-key");
  });
});

interface State {
  total: number;
}
interface Act {
  type: "add";
  payload: number;
}
const schema: Schema = { safeParse: () => ({ success: true }) };
const app: AppDefinition<State, Act> = {
  id: "sig",
  version: 1,
  actions: { add: { schema, policy: "strict", paths: () => ["/total"] } },
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};
const ROOM = "r" as RoomId;
const incAction = (id: string, baseSeq: number, actor = "alice"): Action => ({
  type: "add",
  payload: 1,
  actionId: id,
  baseSeq,
  actor,
});

async function entriesOf(store: ReturnType<typeof createMemoryLogStore>): Promise<LogEntry[]> {
  const out: LogEntry[] = [];
  for await (const e of store.read(ROOM, 1, 1000)) out.push(e);
  return out;
}

describe("signing module", () => {
  const keys = generateKeyPair(scheme, fixedRandom);
  const signer = createActionSigner(scheme, encoder, keys);
  const build = (store = createMemoryLogStore(), module = createSigningModule(scheme, encoder)) =>
    createServer(app).clock(new FakeClock(1_000)).store(store).hashAlgorithm(createSha256()).module(module).build();

  it("logs valid signed actions, rejects bad ones with BAD_SIGNATURE and never logs the rejection", async () => {
    const store = createMemoryLogStore();
    const server = build(store);
    await server.join(ROOM, "alice");
    await server.join(ROOM, "mallory");

    const good = await server.submit(ROOM, signer.sign(incAction("a1", 0)));
    expect(good.ok).toBe(true);

    const tampered: SignedAction = { ...signer.sign(incAction("a2", 1)), action: incAction("a2", 1, "mallory") };
    for (const bad of [tampered, { action: incAction("a3", 1) }]) {
      expect(await server.submit(ROOM, bad)).toMatchObject({ ok: false, code: ErrorCodes.BAD_SIGNATURE });
    }
    expect((await store.head(ROOM)).seq).toBe(1);
    await server.close();
  });

  it("registers a verify step that passes a signed log and catches a forged entry", async () => {
    const store = createMemoryLogStore();
    const server = build(store);
    await server.join(ROOM, "alice");
    await server.submit(ROOM, signer.sign(incAction("a1", 0)));
    expect(server.verifySteps.map((s) => s.name)).toEqual(["signatures"]);
    expect(await server.verifyRoom(ROOM)).toMatchObject({ ok: true });

    const [entry] = await entriesOf(store);
    const step = createSignatureVerifyStep(scheme, encoder);
    const forged = { ...entry!, signedAction: { ...entry!.signedAction, action: incAction("x", 0) } };
    const ctx = {
      header: {} as never,
      hashAlgorithm: {} as never,
      entries: async function* () {
        yield forged;
      },
    };
    expect(await step.run(ctx)).toEqual({ failedAtSeq: 1, reason: "signature check failed: mismatch" });
    await server.close();
  });

  it("does not change existing logs when installed on a store that already has entries", async () => {
    const store = createMemoryLogStore();
    const plain = createServer(app).clock(new FakeClock(1_000)).store(store).hashAlgorithm(createSha256()).build();
    await plain.join(ROOM, "alice");
    await plain.submit(ROOM, { action: incAction("old", 0) });
    await plain.close();
    const before = await entriesOf(store);

    const server = build(store, createSigningModule(scheme, encoder, { allowUnsigned: true }));
    await server.join(ROOM, "alice");
    expect(await server.submit(ROOM, signer.sign(incAction("new", 1)))).toMatchObject({ ok: true });

    const after = await entriesOf(store);
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after).toHaveLength(2);
    expect(await server.verifyRoom(ROOM)).toMatchObject({ ok: true });
    await server.close();
  });

  it("rejects bad signatures through the gateway and acks good ones", async () => {
    const fake = new FakeTransport();
    const store = createMemoryLogStore();
    const server = build(store);
    createGateway({
      transport: fake,
      server,
      store,
      authenticator: { authenticate: async () => ({ actor: "alice", role: "member" }) },
    }).start();
    const conn: ConnectionId = fake.connect();
    const send = (signedAction: SignedAction): void =>
      fake.clientSend(conn, encodeMessage({ type: "action", roomId: ROOM, signedAction }));
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    };
    fake.clientSend(conn, encodeMessage({ type: "join", roomId: ROOM, lastSeq: 0, credentials: "t" }));
    await settle();
    fake.drain(conn);

    send({ action: incAction("b1", 0) });
    send(signer.sign(incAction("g1", 0)));
    await settle();

    const messages = fake.drain(conn).map((raw) => {
      const decoded = decodeMessage(raw);
      if (!decoded.ok) throw new Error(decoded.reason);
      return decoded.message;
    });
    expect(messages).toMatchObject([
      { type: "reject", actionId: "b1", rejection: { code: ErrorCodes.BAD_SIGNATURE } },
      { type: "ack", actionId: "g1", seq: 1 },
      { type: "entry", entry: { seq: 1 } },
    ]);
    expect((await store.head(ROOM)).seq).toBe(1);
    await server.close();
  });
});
