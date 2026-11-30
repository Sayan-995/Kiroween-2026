import type { ActorId, HitReport } from './actor.js';
import type { FormId } from './form.js';
import type { Vec3 } from './geometry.js';

/** Where the connection to the match stands. `refused` means the server will not let this player in. */
export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'refused' | 'closed';

/** Answer to a submitted action. `reason` is set when `ok` is false. */
export interface ActionOutcome {
  readonly ok: boolean;
  readonly reason?: string;
}

/** The room as the shared match state describes it. Times are on the server clock (see `MatchSession.serverNow`). */
export interface MatchRoomView {
  /** The room code, which is also the room id. */
  readonly code: string;
  readonly createdAt: number;
  /** End of the lobby and start of the match. */
  readonly startsAt: number;
  /** End of the match: from then on the scores are final. */
  readonly endsAt: number;
  /** The player who created the room, or who opened it again for the current game. */
  readonly host: ActorId;
  /** 1 for the first game in the room, then one more each time the room is opened again. A change means a new lobby. */
  readonly round: number;
  /**
   * Who may open the room for a new game once this one is over: the host, or the first player still in the room when
   * the host's page has left. Undefined when nobody is in.
   */
  readonly reopener: ActorId | undefined;
}

/** One player as the shared match state describes it. */
export interface MatchPlayerView {
  readonly id: ActorId;
  /** Display name. Untrusted text: show it as text only. */
  readonly name: string;
  /** 0 for the host, then 1, 2, ... in join order. */
  readonly order: number;
  readonly health: number;
  readonly maxHealth: number;
  readonly alive: boolean;
  /** Height in millimetres. */
  readonly heightMm: number;
  readonly kills: number;
  readonly deaths: number;
  /** Index into the spawn point list. */
  readonly spawnIndex: number;
  /** Counts respawns. A change tells the view that the player jumped to a new place. */
  readonly respawns: number;
  /** Logical time of death, or null while alive. */
  readonly diedAt: number | null;
  readonly killer: ActorId | null;
  /** The logged form. Use `formEndsAt` with the server clock for the form that counts now. */
  readonly form: FormId;
  /** Server time an animal form runs out, or null while the logged form is the soldier. */
  readonly formEndsAt: number | null;
  /** Server time from which the next transformation into an animal is allowed. */
  readonly formReadyAt: number;
  /** True while a venomous bite is taking health every second. `health` already counts the venom up to now. */
  readonly poisoned: boolean;
  /** Server time from which this player may bite again. */
  readonly biteReadyAt: number;
}

/**
 * The local player's own health kits and ammo packs. Nobody else sees or takes them. The room only says when each one is
 * back; the game decides where it lies (closer the less health or ammo is left) and when it is near enough to take.
 */
export interface OwnPickupsView {
  /** Server time from which each kit can be taken. The index is what `requestPickup` takes. */
  readonly kitsReadyAt: readonly number[];
  /** Server time from which each ammo pack can be taken. The index is what `requestAmmoPickup` takes. */
  readonly ammoReadyAt: readonly number[];
}

export interface MatchView {
  /** Sequence number of the newest log entry applied. */
  readonly seq: number;
  readonly players: readonly MatchPlayerView[];
  /** The local player's own kits and packs, or undefined while it is not in the match. */
  readonly pickups: OwnPickupsView | undefined;
  /** The local player, or undefined while it is not in the match. */
  readonly self: MatchPlayerView | undefined;
  /** The room, or undefined until it has been created. */
  readonly room: MatchRoomView | undefined;
}

/** The rules the client needs, in metres. */
export interface MatchRulesView {
  readonly maxHealth: number;
  readonly maxPlayers: number;
  readonly lobbyDurationMs: number;
  readonly matchDurationMs: number;
  readonly maxFormMs: number;
  readonly formCooldownMs: number;
  /** The forms other than the soldier a player may take in this match. */
  readonly animalForms: readonly FormId[];
  readonly respawnDelayMs: number;
  readonly spawnProtectionMs: number;
  /** Least time between two bites of one player. */
  readonly biteCooldownMs: number;
  /** Health a bitten player loses every second until it touches a health kit. */
  readonly venomDamagePerSecond: number;
  /** Rounds an ammo pack adds to the soldier's reserve. */
  readonly ammoPackRounds: number;
  /** Most kits, and most ammo packs, a player has out at once. Together at most 6. */
  readonly healthKitCount: number;
  readonly ammoPackCount: number;
  /** A new kit or pack lies about this many metres from the player when nothing is left... */
  readonly pickupNearMeters: number;
  /** ... and about this far when almost nothing is missing. */
  readonly pickupFarMeters: number;
  readonly spawnPoints: readonly { readonly x: number; readonly z: number }[];
}

/** One sample of a player's body, sent about 20 times per second over the unlogged channel. */
export interface PoseSample {
  /** Counts samples of one sender. */
  readonly seq: number;
  /** Sender's clock in milliseconds. Only used to space samples, never compared with the receiver's clock. */
  readonly sentAtMs: number;
  /** Position of the feet. */
  readonly position: Vec3;
  readonly velocity: Vec3;
  readonly yaw: number;
  readonly pitch: number;
  readonly grounded: boolean;
  readonly firing: boolean;
  readonly reloading: boolean;
  readonly respawns: number;
  /** The body the sender has now (soldier, eagle, ...). */
  readonly form: FormId;
  /** What the body is doing in its form (one of `MOTION_NAMES`). */
  readonly motion: string;
}

/** "This player fired from here to there", for bullet streaks and marks on other screens. */
export interface ShotNotice {
  readonly origin: Vec3;
  readonly end: Vec3;
  /** Surface normal when the shot hit the terrain, otherwise null. */
  readonly surfaceNormal: Vec3 | null;
}

/** Everything the game needs from the network. The game depends on this port, not on SyncEngine. */
export interface MatchSession {
  readonly roomId: string;
  readonly selfId: ActorId;
  readonly rules: MatchRulesView;
  start(): void;
  close(): void;
  status(): ConnectionStatus;
  /** Why the join was refused, once the status is `refused`. */
  refusal(): string | undefined;
  onStatus(listener: (status: ConnectionStatus) => void): () => void;
  view(): MatchView;
  /**
   * Estimated server clock in milliseconds, or undefined until this page's join was applied. Only for showing the
   * countdown and leaving the lobby screen; the rules never use it.
   */
  serverNow(): number | undefined;
  onView(listener: (view: MatchView, previous: MatchView) => void): () => void;
  /** Throttled to the configured rate; dropped while not connected. */
  sendPose(pose: PoseSample): void;
  sendShot(shot: ShotNotice): void;
  onPose(listener: (from: ActorId, pose: PoseSample) => void): () => void;
  onShot(listener: (from: ActorId, shot: ShotNotice) => void): () => void;
  reportHit(hit: HitReport): Promise<ActionOutcome>;
  /** The local player (as the snake) bit `target`. The room takes the bite's health and starts the venom. */
  reportBite(target: ActorId): Promise<ActionOutcome>;
  requestRespawn(): Promise<ActionOutcome>;
  /** Asks the room to change the local player's form. */
  requestTransform(to: FormId): Promise<ActionOutcome>;
  /** Picks up the health kit `kit` (the local player has reached it). */
  requestPickup(kit: number): Promise<ActionOutcome>;
  /** Picks up the ammo pack `pack` (the local player has reached it). Add `rules.ammoPackRounds` to the reserve once accepted. */
  requestAmmoPickup(pack: number): Promise<ActionOutcome>;
  /** Asks the room to start the match in a few seconds. Only the host's request is accepted, and only in the lobby. */
  requestStart(): Promise<ActionOutcome>;
  /**
   * After the end, opens the same room for a new game: a new lobby, fresh health and scores, and new players may join.
   * Only `room.reopener` is accepted.
   */
  requestReopen(): Promise<ActionOutcome>;
}
