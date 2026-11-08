export const PACKAGE_NAME = "@syncengine/blame";

export { diffPaths } from "./diff.js";
export { BlameIndex } from "./index-store.js";
export { BlameRebuildError, rebuildBlameIndex } from "./rebuild.js";
export type { RebuildBlameOptions } from "./rebuild.js";
export type { BlameChange, PathChange } from "./index-store.js";
