export const PACKAGE_NAME = "@syncengine/datatypes";

export { counter, CounterError, COUNTER_ZERO } from "./counter.js";
export type { CounterErrorCode, CounterInput, CounterValue } from "./counter.js";
export { register, RegisterError } from "./register.js";
export type { JsonValue } from "./register.js";
export { set, SetError } from "./set.js";
export type { SetValue } from "./set.js";
export { map, MapError } from "./map.js";
export type { MapValue } from "./map.js";
export { list, ListError, listIds, listValues } from "./list.js";
export type { ListErrorCode, ListItem, ListValue } from "./list.js";
export { position, positionBetween, comparePositions, PositionError } from "./position.js";
