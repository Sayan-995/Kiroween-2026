import type { TransportMessage } from "@syncengine/contracts";
import { MESSAGE_TYPES, type MessageType, type ProtocolMessage } from "./messages.js";

/** Result of decoding a wire payload. */
export type DecodeResult =
  | { readonly ok: true; readonly message: ProtocolMessage }
  | { readonly ok: false; readonly reason: string };

/** Encodes a message as a JSON text frame. */
export function encodeMessage(msg: ProtocolMessage): string {
  return JSON.stringify(msg);
}

type Rec = Record<string, unknown>;

const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string";
const isSeq = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;

/** Field checks per message type. Deep entry and action validation belongs to the engine. */
const CHECKS: Record<MessageType, (m: Rec) => boolean> = {
  join: (m) => isStr(m.roomId) && isSeq(m.lastSeq) && (m.credentials === undefined || isStr(m.credentials)),
  action: (m) => isStr(m.roomId) && isRec(m.signedAction) && isRec(m.signedAction.action),
  entry: (m) => isStr(m.roomId) && isRec(m.entry) && isSeq(m.entry.seq),
  "catch-up": (m) =>
    isStr(m.roomId) &&
    Array.isArray(m.entries) &&
    m.entries.every((e) => isRec(e) && isSeq(e.seq)) &&
    typeof m.done === "boolean",
  ack: (m) => isStr(m.roomId) && isStr(m.actionId) && isSeq(m.seq),
  reject: (m) =>
    isStr(m.roomId) &&
    isStr(m.actionId) &&
    isRec(m.rejection) &&
    m.rejection.ok === false &&
    isStr(m.rejection.code),
  replay: (m) => isStr(m.roomId) && isStr(m.requestId) && isSeq(m.seq),
  "replay-result": (m) => isStr(m.roomId) && isStr(m.requestId) && isSeq(m.seq) && "state" in m,
  "ephemeral-send": (m) => isStr(m.roomId) && "payload" in m,
  ephemeral: (m) => isStr(m.roomId) && isStr(m.from) && "payload" in m,
  ping: (m) => isStr(m.nonce),
  pong: (m) => isStr(m.nonce),
};

/** Decodes and shape-checks a wire payload. Never throws. */
export function decodeMessage(raw: TransportMessage): DecodeResult {
  // The protocol uses text frames; binary framing is the adapter's concern.
  if (typeof raw !== "string") return { ok: false, reason: "binary frames are not supported" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, reason: "malformed payload" };
  }
  if (!isRec(parsed) || !isStr(parsed.type)) {
    return { ok: false, reason: "missing message type" };
  }
  const type = parsed.type;
  if (!(MESSAGE_TYPES as readonly string[]).includes(type)) {
    return { ok: false, reason: `unknown message type: ${type}` };
  }
  if (!CHECKS[type as MessageType](parsed)) {
    return { ok: false, reason: `invalid ${type} message` };
  }
  return { ok: true, message: parsed as unknown as ProtocolMessage };
}
