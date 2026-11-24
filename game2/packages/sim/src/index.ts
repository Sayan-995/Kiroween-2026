// Public entry point of @game2/sim: pure, headless simulation. No DOM, no Three.js, no physics library.
export { DEFAULT_MOVEMENT_CONFIG, resolveMovementConfig, validateMovementConfig } from './movement-config.js';
export type { ConfigError } from './movement-config.js';
export { createStepAccumulator } from './step-accumulator.js';
export type { StepAccumulator, StepPlan } from './step-accumulator.js';
export { resolveSpawn } from './spawn.js';
export type { SpawnError } from './spawn.js';
export { createPlayerSim } from './player-sim.js';
export type { PlayerSim, PlayerSimDeps } from './player-sim.js';
export { isSprinting } from './input-rules.js';
export { DEFAULT_ACTOR_HITBOX, REFERENCE_ACTOR_HEIGHT, findActorHit } from './hit-test.js';
export { DEFAULT_NPC_CONFIG, deriveNpcSetup, resolveNpcConfig } from './npc-config.js';
export type { NpcConfig, NpcConfigError, NpcSetup } from './npc-config.js';
export type { ActorHit, ActorHitbox, HitTarget } from './hit-test.js';
export { DEFAULT_DAMAGE_CONFIG, damageFor } from './damage.js';
export type { DamageConfig } from './damage.js';
export { DEFAULT_NPC_BRAIN_CONFIG, createNpcBrain } from './npc-brain.js';
export type { NpcBrain, NpcBrainConfig, NpcIntent, Perception } from './npc-brain.js';
export { createNpcActor } from './npc-actor.js';
export type { NpcActor, NpcActorDeps } from './npc-actor.js';
export { DEFAULT_WEAPON_CONFIG, createWeaponSim, validateWeaponConfig } from './weapon-sim.js';
export type {
  WeaponConfig,
  WeaponConfigError,
  WeaponEvent,
  WeaponFrame,
  WeaponPhase,
  WeaponSim,
  WeaponState,
  WeaponStep,
} from './weapon-sim.js';
export type { NpcTarget } from './npc-actor.js';
export { chargedLaunch, flatJumpDistance, predictLanding } from './forms/charged-jump.js';
export type { JumpLaunch, PredictedLanding } from './forms/charged-jump.js';
export { createFormRegistry } from './forms/form-registry.js';
export type { FormRegistry } from './forms/form-registry.js';
export { DEFAULT_TRANSFORM_SETTINGS, createSoldierSpec, resolveFormsConfig } from './forms/form-spec.js';
export type {
  BiteChargeConfig,
  BiteStrikeConfig,
  BiteConfig,
  ChaseConfig,
  DiveConfig,
  FlightConfig,
  FormAsset,
  FormSpec,
  FormsConfig,
  FormsConfigError,
  JumpChargeConfig,
  LocomotionKind,
  PostureConfig,
  SlamConfig,
  TransformSettings,
  ViewKind,
} from './forms/form-spec.js';
export { createFormedPlayerSim } from './forms/formed-player-sim.js';
export type { FormedPlayerSim, FormedPlayerSimDeps, TransformRefusal, TransformResult } from './forms/formed-player-sim.js';
export type { Facing } from './forms/locomotion.js';
