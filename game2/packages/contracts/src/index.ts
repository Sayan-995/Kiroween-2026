// Public entry point of @game2/contracts: types and ports only, plus the tiny Result helpers.
export type { Bounds3, CollisionMesh, RayHit, Vec3 } from './geometry.js';
export type { InputFrame, InputSource } from './input.js';
export type { PlayerState } from './state.js';
export type { MovementConfig } from './movement-config.js';
export type {
  CharacterBody,
  CharacterConfig,
  MoveOptions,
  MoveResult,
  PhysicsError,
  PhysicsWorld,
  PhysicsWorldFactory,
} from './physics.js';
export type { ByteSource, Clock } from './io.js';
export type { Result } from './result.js';
export { err, ok } from './result.js';
export type { ModuleId, PartyMemberId, EntityId, ZoneId, PoiId } from './expedition/ids.js';
export type { RuleInt, Mrad, PerMille, Cm3 } from './expedition/numbers.js';
export { isRuleInt } from './expedition/numbers.js';
export type { Command, Rejection } from './expedition/command.js';
export type { DomainEvent, TickRecord, LogHeader } from './expedition/event.js';
export { LOG_FORMAT_VERSION } from './expedition/event.js';
export type { RuleRng } from './expedition/rng.js';
export type { LogReader, LogStore } from './expedition/log-store.js';
export type { Zone, PointOfInterest, ZoneConfig, ZoneQueries } from './expedition/zones.js';
export type { PoseSample, RecordedPoseSample } from './expedition/pose.js';
export type { MatchConfig, PartyMember, EnabledModule } from './expedition/match-config.js';
export type { CoreState, InitContext, ModuleContext, Validator, CommandHandler, Reducer, TickSystem, Observer, ExpeditionModule } from './expedition/module.js';
