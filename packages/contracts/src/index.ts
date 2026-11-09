export const PACKAGE_NAME = "@syncengine/contracts";

export type {
  ActorId,
  ApplicationId,
  ApplicationRef,
  ApplicationVersion,
  BigNumberString,
  LogicalTime,
  Role,
  RoomId,
  Seq,
} from "./ids.js";
export type { ConflictDetails, Context, InitContext, SeededRng } from "./context.js";
export { CONTRACTS_VERSION, ENTRY_HASH_FIELDS, LOG_FORMAT_VERSION } from "./log.js";
export type {
  Action,
  Checkpoint,
  LogEntry,
  LogExport,
  LogHeader,
  SignedAction,
} from "./log.js";
export type {
  Accepted,
  AnchorAdapter,
  LifecycleHook,
  Middleware,
  MiddlewareContext,
  Next,
  Outcome,
} from "./extensions.js";
export type {
  Clock,
  ConnectionId,
  HashAlgorithm,
  Lease,
  RoomLease,
  Transport,
  TransportHandler,
  TransportMessage,
} from "./runtime.js";
export type {
  CheckpointStore,
  Head,
  LogStore,
  Receipt,
  ReceiptStore,
  Snapshot,
  SnapshotStore,
} from "./storage.js";
export type { ChangeLookup, ChangeRecord, PathChangeRecord } from "./change.js";
export type {
  ConflictFailure,
  ConflictQuery,
  ConflictResolverPort,
  ConflictVerdict,
  ProceedVerdict,
  ProceedWithConflictVerdict,
  RebaseVerdict,
} from "./conflict.js";
export type { Module, ServerBuilderHost } from "./module.js";
export type {
  CheckpointSource,
  EntrySource,
  StepFailure,
  VerifyContext,
  VerifyStep,
} from "./verify.js";
export type { StateAtPort, StateAtResult } from "./state.js";
export type {
  EphemeralChannelPort,
  EphemeralHub,
  EphemeralListener,
  EphemeralSendResult,
} from "./ephemeral.js";
export type { AuthRequest, Authenticator, Identity } from "./auth.js";
export type { AppDefinition, Result } from "./app.js";
export type { ActionSpec, Schema, SchemaResult } from "./schema.js";
export { ErrorCodes } from "./errors.js";
export type { ConflictRejection, ErrorCode, Rejection } from "./errors.js";
