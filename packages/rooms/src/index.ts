export const PACKAGE_NAME = "@syncengine/rooms";

export { REPLAY_ROLE, Room, RoomFactory, type RoomFactoryOptions, type RoomState } from "./room.js";
export { InProcessRoomLease } from "./lease.js";
export { RoomLeaseError, Server, ServerBuilder, createServer } from "./server.js";
export type { Module, ServerBuilderHost } from "@syncengine/contracts";
export { RoomRegistry, type RoomOpener, type RoomRegistryOptions } from "./registry.js";
