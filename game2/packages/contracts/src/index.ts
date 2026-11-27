// Public entry point of @game2/contracts: types and ports only, plus the tiny Result helpers.
export type { Bounds3, CollisionMesh, RayHit, Vec3 } from './geometry.js';
export type { InputFrame, InputSource } from './input.js';
export type { PlayerState } from './state.js';
export type { MovementConfig } from './movement-config.js';
export type {
  CharacterBody,
  CharacterConfig,
  CharacterObstacle,
  MoveOptions,
  MoveResult,
  PhysicsError,
  PhysicsWorld,
  PhysicsWorldFactory,
} from './physics.js';
export type { ByteSource, Clock } from './io.js';
export type { FormId } from './form.js';
export { MOTION_NAMES, SOLDIER_FORM, isLandingMotion } from './form.js';
export type { ActorEvent, ActorFeed, ActorId, ActorSnapshot, ActorUpdate, HitPart, HitReport, HitResult } from './actor.js';
export type {
  ActionOutcome,
  ConnectionStatus,
  MatchPlayerView,
  MatchRulesView,
  MatchSession,
  MatchView,
  OwnPickupsView,
  PoseSample,
  ShotNotice,
} from './match.js';
export type { Result } from './result.js';
export { err, ok } from './result.js';
