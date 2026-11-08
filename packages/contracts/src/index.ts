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
export { ErrorCodes } from "./errors.js";
export type { ConflictRejection, ErrorCode, Rejection } from "./errors.js";
