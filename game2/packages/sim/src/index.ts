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
