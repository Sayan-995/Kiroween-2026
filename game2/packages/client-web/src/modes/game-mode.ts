import type { ActorEvent, Bounds3, FormId, Clock, MovementConfig, PhysicsWorld, PlayerState, Vec3 } from '@game2/contracts';
import type { FormedPlayerSim, FormRegistry, FormSpec, TransformResult, WeaponSim } from '@game2/sim';
import type { ActorRegistry } from '../actors/actor-registry.js';
import type { FppCamera } from '../camera/fpp-camera.js';
import type { RifleAsset } from '../view/character/rifle-asset.js';
import type { ClientOptions } from '../client-options.js';
import type { Hud } from '../hud/hud.js';
import type { MapMarker } from '../hud/mini-map.js';
import type { PlayerPanel } from '../hud/player-panel.js';
import type { Object3D } from 'three';

/** What a mode may use. Everything is injected; a mode keeps its own state in its closure. */
export interface ModeContext {
  readonly win: Window;
  readonly doc: Document;
  readonly hudRoot: HTMLElement;
  readonly hud: Hud;
  /** Top left: the badge with the weapon or the animal, the health bar and the animal bar. The game shows the animal; the mode fills in the rest. */
  readonly playerPanel: PlayerPanel;
  readonly options: ClientOptions;
  readonly clock: Clock;
  readonly world: PhysicsWorld;
  readonly bounds: Bounds3;
  readonly movementConfig: MovementConfig;
  /** Where the first spawn is looked for. */
  readonly spawnPoint: { readonly x: number; readonly z: number };
  readonly sim: FormedPlayerSim;
  /** The forms of this game and their numbers. */
  readonly forms: FormRegistry;
  readonly weapon: WeaponSim;
  readonly rig: FppCamera;
  /**
   * Steps and draws the other characters. The character models download in the background after the game starts, so
   * a character added early is drawn once its model is in.
   */
  readonly registry: ActorRegistry | undefined;
  /** The rifle model, for modes that draw it themselves (for example as the weapon icon). It arrives with the background download; undefined when it failed. */
  readonly rifle: Promise<RifleAsset | undefined>;
  /** The newest state of the local player. */
  readonly player: () => PlayerState;
  /** The world scene, for things a mode draws itself (for example the health kits of a match). */
  readonly scene: Object3D;
  /** Dots on the mini map, for example the health kits. */
  readonly setMapMarkers: (markers: readonly MapMarker[]) => void;
}

/** A shot of the local player, for modes that tell others about it. */
export interface LocalShot {
  readonly origin: Vec3;
  readonly end: Vec3;
  /** Surface normal when the shot hit the terrain, otherwise null. */
  readonly surfaceNormal: Vec3 | null;
}

export interface ModeStep {
  /** `locked` makes the loop feed neutral input to the player and the weapon (for example while dead). */
  readonly controls: 'enabled' | 'locked';
  /** Change into the next form on the next step, even while the controls are locked. Only used when `transformsBy` is `mode`. */
  readonly transform?: boolean;
}

/**
 * The part of the game that differs between playing against the NPC and playing against other people.
 * The loop, input, camera, weapon, HUD, actor registry, bullet marks and streaks are shared.
 */
export interface GameMode {
  readonly name: 'offline' | 'match';
  /** Id of the local player in hit reports. */
  readonly selfId: string;
  /** Whether the health bar floats over other characters. */
  readonly showHealthBars: boolean;
  /** Whether the player may change form at all. */
  readonly formsEnabled: boolean;
  /**
   * Who decides a change of form. `local`: the T key changes the form at once (offline). `mode`: a T press goes to
   * `onTransformKey`, and the form changes only when a `ModeStep` asks for it (in a match, the room decides).
   */
  readonly transformsBy: 'local' | 'mode';
  /** Whether a form without a rifle may use its attack (the eagle's dive). */
  readonly formAttacks: boolean;
  /**
   * False while a transformation would be refused now (cooldown, lobby, dead), so T does not open the animal wheel; the
   * press then goes to `onTransformKey`, which says why. Undefined: always ready.
   */
  transformReady?(): boolean;
  /** The animals the rules allow, for the choice wheel of the T key. Undefined: every animal that loaded. */
  readonly allowedAnimals?: readonly FormId[];
  /** Adds the other characters and the mode's HUD pieces. Called once, before the loop starts. */
  attach(ctx: ModeContext): void;
  /** Called after every fixed step (player, weapon and actors have stepped). */
  onFixedStep(player: PlayerState): ModeStep;
  /** Events of the other characters from the last fixed step. */
  onActorEvents(events: readonly ActorEvent[]): void;
  onLocalShot(shot: LocalShot): void;
  /** The T key was pressed. Only called when `transformsBy` is `mode`. */
  onTransformKey(): void;
  /** Makes id the animal that the next change of form turns the player into. False when it cannot be used. */
  selectAnimal(id: FormId): boolean;
  /** The answer of the simulation to a change of form. */
  onTransformResult(result: TransformResult): void;
  /** The key hints for the HUD while the player is in this form. */
  keyHint(spec: FormSpec): string;
  /** Called once per drawn frame, after the actors were posed. `feet` is the interpolated player position. */
  onFrame(feet: Vec3, deltaSeconds: number): void;
  dispose(): void;
}

/** A mode the player picked, and how it ends. The page goes back to Home when `left` resolves. */
export interface ChosenMode {
  readonly mode: GameMode;
  /** Resolves once, when the player leaves (the lobby's Leave, the final screen, or Leave in Settings). */
  readonly left: Promise<void>;
  /** Leaves now. Safe to call more than once. */
  leave(): void;
}
