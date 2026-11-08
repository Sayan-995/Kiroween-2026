export const PACKAGE_NAME = "@syncengine/test-kit";
export {
  assertBlameEqualsBruteForce,
  assertConflictRejected,
  assertRebasedOnto,
} from "./conflict-assertions.js";
export type { BlameChangeView, BlameReader, BlameStep, DecisionView } from "./conflict-assertions.js";
export { FakeClock } from "./fake-clock.js";
export { FakeTransport } from "./fake-transport.js";
export type { SentMessage } from "./fake-transport.js";
export {
  AssertionFailure,
  assertReconnectConvergence,
  assertReplayEqualsLive,
  assertTamperDetectedAt,
  assertVerifies,
  tamperEntry,
} from "./log-assertions.js";
export type { LatestStateSource, ReplicaView } from "./log-assertions.js";
export { SeededRng } from "./seeded-rng.js";
