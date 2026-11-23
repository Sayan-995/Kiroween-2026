import { PACKAGE_NAME } from "@syncengine/contracts";

export const WHITEBOARD_PACKAGE = "@syncengine/whiteboard";
export { PACKAGE_NAME as CONTRACTS_PACKAGE };

export * from "./domain/types.js";
export * from "./domain/schemas.js";
export * from "./domain/app.js";
export * from "./server/create-server.js";
export * from "./server/run.js";
export * from "./server/room-auth.js";
export * from "./client/whiteboard-client.js";
export * from "./domain/summary.js";
