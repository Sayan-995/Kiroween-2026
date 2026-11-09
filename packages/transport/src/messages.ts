import type { LogEntry, Rejection, Seq, SignedAction } from "@syncengine/contracts";

/**
 * Wire message envelopes (R6). Plain JSON-compatible data; the adapter owns framing.
 * Large numbers are never sent as floats; sequence numbers are safe integers.
 */

/** Client asks to join a room, resuming after `lastSeq` (0 for a fresh join). */
export interface JoinMessage {
  readonly type: "join";
  readonly roomId: string;
  readonly lastSeq: Seq;
  /** Optional opaque credential for the gateway's authenticator. */
  readonly credentials?: string;
}

/** Client submits an action built on `signedAction.action.baseSeq`. */
export interface ActionMessage {
  readonly type: "action";
  readonly roomId: string;
  readonly signedAction: SignedAction;
}

/** Server broadcasts one newly appended entry. */
export interface EntryMessage {
  readonly type: "entry";
  readonly roomId: string;
  readonly entry: LogEntry;
}

/** Server streams a batch of entries after the client's `lastSeq`. */
export interface CatchUpMessage {
  readonly type: "catch-up";
  readonly roomId: string;
  readonly entries: readonly LogEntry[];
  /** True on the final batch of the catch-up stream. */
  readonly done: boolean;
}

/** Server confirms an action was appended at `seq`. */
export interface AckMessage {
  readonly type: "ack";
  readonly roomId: string;
  readonly actionId: string;
  readonly seq: Seq;
}

/** Server reports an action was rejected. Rejected actions are never logged. */
export interface RejectMessage {
  readonly type: "reject";
  readonly roomId: string;
  readonly actionId: string;
  readonly rejection: Rejection;
}

/** Client asks for the room state after `seq` (R7). `requestId` correlates the reply. */
export interface ReplayRequestMessage {
  readonly type: "replay";
  readonly roomId: string;
  readonly requestId: string;
  readonly seq: Seq;
}
/** Server answers a replay request. Failures come back as `reject` with `actionId = requestId`. */
export interface ReplayResultMessage {
  readonly type: "replay-result";
  readonly roomId: string;
  readonly requestId: string;
  readonly seq: Seq;
  readonly state: unknown;
}
/** Client sends a transient payload to the other members of a room. Never logged. */
export interface EphemeralSendMessage {
  readonly type: "ephemeral-send";
  readonly roomId: string;
  readonly payload: unknown;
}
/** Server delivers another member's transient payload. `from` is the sender's connection id. */
export interface EphemeralMessage {
  readonly type: "ephemeral";
  readonly roomId: string;
  readonly from: string;
  readonly payload: unknown;
}
/** Liveness probe. */
export interface PingMessage {
  readonly type: "ping";
  readonly nonce: string;
}

/** Liveness reply echoing the probe's nonce. */
export interface PongMessage {
  readonly type: "pong";
  readonly nonce: string;
}

export type ClientMessage =
  | JoinMessage
  | ActionMessage
  | ReplayRequestMessage
  | EphemeralSendMessage
  | PingMessage
  | PongMessage;
export type ServerMessage =
  | ReplayResultMessage
  | EphemeralMessage
  | EntryMessage
  | CatchUpMessage
  | AckMessage
  | RejectMessage
  | PingMessage
  | PongMessage;
export type ProtocolMessage = ClientMessage | ServerMessage;

export const MESSAGE_TYPES = [
  "join",
  "action",
  "entry",
  "catch-up",
  "ack",
  "reject",
  "replay",
  "replay-result",
  "ephemeral-send",
  "ephemeral",
  "ping",
  "pong",
] as const;

export type MessageType = (typeof MESSAGE_TYPES)[number];
