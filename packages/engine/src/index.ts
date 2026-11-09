export const PACKAGE_NAME = "@syncengine/engine";

export { MiddlewareChain, NextCalledTwiceError, type Terminal } from "./middleware-chain.js";

export { ShapeValidation, type ActionSpecs } from "./shape-middleware.js";

export { RateLimit, type RateLimitOptions } from "./rate-limit-middleware.js";

export { Dedupe, type DedupeOptions } from "./dedupe-middleware.js";

export {
  ANY_ACTION,
  PermissionCheck,
  isAllowed,
  type Permissions,
} from "./permission-middleware.js";

export {
  validateAndApply,
  type Applied,
  type ValidateApplyResult,
} from "./validate-apply.js";

export {
  checkConflict,
  type ConflictStageOptions,
  type ConflictStageResult,
} from "./conflict-stage.js";

export {
  AppendStep,
  RoomCommit,
  type Appended,
  type AppendStepOptions,
  type EntryWriter,
  type RoomCommitOptions,
} from "./append-step.js";

export {
  HookDispatcher,
  type HookErrorInfo,
  type HookErrorSink,
} from "./hook-dispatcher.js";

export {
  Mailbox,
  MailboxClosedError,
  MailboxFullError,
  type MailboxHandler,
  type MailboxOptions,
} from "./mailbox.js";
