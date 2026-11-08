export const PACKAGE_NAME = "@syncengine/rooms";

export { REPLAY_ROLE, Room, RoomFactory, type RoomFactoryOptions, type RoomState } from "./room.js";
export { InProcessRoomLease } from "./lease.js";
export { RoomLeaseError, Server, ServerBuilder, createServer, type Module } from "./server.js";
export { RoomRegistry, type RoomOpener, type RoomRegistryOptions } from "./registry.js";
