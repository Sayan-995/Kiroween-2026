export const PACKAGE_NAME = "@syncengine/transport";

export { decodeMessage, encodeMessage } from "./codec.js";
export type { DecodeResult } from "./codec.js";
export { MESSAGE_TYPES } from "./messages.js";
export type {
  AckMessage,
  ActionMessage,
  CatchUpMessage,
  ClientMessage,
  EntryMessage,
  EphemeralMessage,
  EphemeralSendMessage,
  JoinMessage,
  MessageType,
  PingMessage,
  PongMessage,
  ProtocolMessage,
  RejectMessage,
  ReplayRequestMessage,
  ReplayResultMessage,
  ServerMessage,
} from "./messages.js";
export { SLOW_CONSUMER_CLOSE_CODE, SLOW_CONSUMER_CLOSE_REASON } from "./backpressure.js";
export type { BackpressureEvent, BackpressureListener } from "./backpressure.js";
export { CLIENT_CONNECTION, createWsClientTransport } from "./ws-client.js";
export type { ClientSocket, WsClientOptions } from "./ws-client.js";
export { DEFAULT_HEARTBEAT_INTERVAL_MS, DEFAULT_MAX_BUFFERED_BYTES, createWsServerTransport } from "./ws-server.js";
export type { HeartbeatScheduler, WsServerOptions } from "./ws-server.js";
export { DEFAULT_CATCH_UP_PAGE_SIZE, createSession } from "./session.js";
export type { Session, SessionOptions } from "./session.js";
export { createMessageTransport } from "./typed-transport.js";
export type { MessageHandler, MessageTransport } from "./typed-transport.js";
