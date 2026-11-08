/**
 * Core ids and primitives (R1). Types only, no behavior.
 * Integers are safe integers; values that may exceed 2^53 are decimal strings.
 */

/** Author-supplied application id. */
export type ApplicationId = string;

/** Application version: a non-negative safe integer. */
export type ApplicationVersion = number;

/** Identifies an application definition at a specific version. */
export interface ApplicationRef {
  readonly id: ApplicationId;
  readonly version: ApplicationVersion;
}

/** Actor identity within a room. */
export type ActorId = string;

/** Room identity. Each room owns isolated state. */
export type RoomId = string;

/** Role names are open strings; `Permissions` maps them to action types. */
export type Role = string;

/** Log sequence number: a non-negative safe integer. */
export type Seq = number;

/** Logical time supplied by the engine, never read from a wall clock. Integer. */
export type LogicalTime = number;

/** Decimal-string encoding for integers outside the safe-integer range. */
export type BigNumberString = string;
