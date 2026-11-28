import { err, ok, SOLDIER_FORM } from '@game2/contracts';
import type { FormId, MovementConfig, Result } from '@game2/contracts';
import { z } from 'zod';
import { DEFAULT_ACTOR_HITBOX, REFERENCE_ACTOR_HEIGHT } from '../hit-test.js';
import type { ActorHitbox } from '../hit-test.js';
import { resolveMovementConfig } from '../movement-config.js';

/** Lengths are metres, speeds metres per second, angles degrees, times seconds. The simulation turns times into whole fixed steps. */
export interface FlightConfig {
  /** Top speed of WASD movement while flapping. */
  readonly flapSpeed: number;
  /** Forward speed while Shift is held. */
  readonly glideSpeed: number;
  /** Speed that W adds and S removes while gliding. */
  readonly glideBoost: number;
  readonly glideBrake: number;
  /** Slowest speed a glide is steered toward. */
  readonly stallSpeed: number;
  /** Sideways and backward speed. */
  readonly strafeSpeed: number;
  /** How fast the velocity follows the wanted velocity while flapping. */
  readonly accel: number;
  /** How fast the speed follows the wanted speed while gliding. */
  readonly glideAccel: number;
  /** Speed gained per second by pointing the nose straight down (and lost by pointing it straight up). */
  readonly pitchSpeedGain: number;
  readonly turnRateDegPerSec: number;
  readonly glideSinkRate: number;
  readonly maxClimbDeg: number;
  readonly maxDiveDeg: number;
  readonly maxHeightAboveGround: number;
  readonly takeoffSeconds: number;
  readonly takeoffExitSpeed: number;
  readonly takeoffClimbSpeed: number;
  readonly landSeconds: number;
  /** A descent below this height above the ground turns into a landing. */
  readonly landStartHeight: number;
  /** The descent speed (m/s) that a landing needs. Slower passes near the ground never land. */
  readonly landMinDescent: number;
  /** While gliding, the bird flaps once every this many seconds, drawn between the two numbers. */
  readonly glideFlapMinSeconds: number;
  readonly glideFlapMaxSeconds: number;
  /** Length of that wingbeat. */
  readonly glideFlapSeconds: number;
  /** Whether the body is already flying right after a transformation, instead of standing on the ground. */
  readonly startsInFlight: boolean;
  /** How far (metres) above the ground the body appears when it starts in flight. */
  readonly startLift: number;
  /** After a transformation into flight the body keeps its speed and climbs for this many seconds. */
  readonly soarSeconds: number;
  /** Extra climb speed (m/s) at the start of that climb; it fades out over `soarSeconds`. */
  readonly soarClimbSpeed: number;
}

export interface DiveConfig {
  readonly cooldownSeconds: number;
  readonly speed: number;
  readonly accel: number;
  readonly damage: number;
  readonly maxSeconds: number;
  readonly minHeightAboveGround: number;
  /** The marker of an aimed dive starts this far ahead along the ground; it lies on the dive line, at most `maxMeters` along it. */
  readonly startMeters: number;
  readonly maxMeters: number;
  /** Everyone within this many metres of where the dive ends is hurt. */
  readonly radius: number;
  /** The dive ends this close to the ground. */
  readonly pullOutHeight: number;
  /** Share of the dive speed that is kept when the dive ends. */
  readonly exitSpeedFactor: number;
  /** After the dive the bird climbs away at this angle and speed for this long, whatever keys are held. */
  readonly pullUpSeconds: number;
  readonly pullUpDeg: number;
  readonly pullUpSpeed: number;
}

/** A venomous bite on Space: a short lunge toward where the player looks, which hurts the first character it reaches. */
export interface BiteConfig {
  /** Wait after a bite before the next one. */
  readonly cooldownSeconds: number;
  /** Health the bite takes at once (outside a match; in a match the room's rules decide). */
  readonly damage: number;
  /** Health the venom takes every second afterwards (outside a match). */
  readonly venomPerSecond: number;
  /** The plain bite's travel is the sprint speed for this long; it is also the nearest an aimed bite goes. */
  readonly lungeSeconds: number;
  /** How far in front of the body the strike's dart carries the head: the aim ring sits this far past where the body stops. */
  readonly reach: number;
  /** Height of the bite above the ground, as a share of the form's height. */
  readonly heightRatio: number;
  readonly strike: BiteStrikeConfig;
  /** A hold of the fire button aims the bite and a quick click is the plain bite. Without it every press is the plain bite. */
  readonly charge?: BiteChargeConfig;
}

/**
 * The strike at the end of the bite's travel, timed from the start of the form's bite clip: the head draws back, darts
 * forward from `hitFromSeconds` to `hitToSeconds` (the only time the bite can reach anyone), and the body gets its
 * keys back at `seconds`. The travel ends as the dart starts, so the head strikes where the body stops.
 */
export interface BiteStrikeConfig {
  readonly hitFromSeconds: number;
  readonly hitToSeconds: number;
  readonly seconds: number;
}

/**
 * The fire button aims the bite while held: the strike lands where the view looks on the ground, from the plain lunge's
 * length (`lungeSeconds` at sprint speed) out to `maxLungeMeters` of travel, and the body keeps moving meanwhile. Letting
 * go strikes: the body slithers that far at sprint speed, then strikes. A quick click is the plain bite, and letting go
 * in the air bites nothing. While the bite cools down a press does nothing.
 */
export interface BiteChargeConfig {
  readonly maxLungeMeters: number;
}

/**
 * Holding the fire button aims a leap while the body keeps moving: its landing starts where the nearest leap lands, and the
 * client moves it farther and closer (`InputFrame.jumpAim`) and along the view; letting go crouches, turns the body to the
 * aim for `windupSeconds` and leaps. The nearest leap takes off at `minForwardSpeed` and rises to `minJumpHeight`, the
 * farthest at `maxForwardSpeed` to `maxJumpHeight`. After landing the body stays put for `landSeconds`. Space stays the
 * plain jump (`jumpForwardSpeed`, `ground.jumpHeight`, `jumpWindupSeconds`, `jumpLandSeconds`), which can be much smaller.
 */
export interface JumpChargeConfig {
  readonly windupSeconds: number;
  readonly minForwardSpeed: number;
  readonly minJumpHeight: number;
  readonly maxForwardSpeed: number;
  readonly maxJumpHeight: number;
  readonly landSeconds: number;
  /** Wait after a leap is let go before the next one can be aimed (0 or absent: none). One per player, like the dive. */
  readonly cooldownSeconds?: number | undefined;
}

/** The landing of a jump hurts every character within `radius` metres of the feet. */
export interface SlamConfig {
  readonly damage: number;
  readonly radius: number;
}

export interface ChaseConfig {
  /** Distance behind the bird and height above it while it flies. */
  readonly distance: number;
  readonly height: number;
  /** The same on the ground: closer, so that mostly the front of the bird is in view. */
  readonly groundDistance: number;
  readonly groundHeight: number;
  /**
   * On the ground the camera looks down at least this steeply (degrees, negative looks down), so it stays above the bird
   * and the player cannot swing it low enough to see the feet.
   */
  readonly groundMaxPitchDeg: number;
  readonly followSeconds: number;
  /** The camera trails the bird by about this long (seconds) when it moves, which keeps the view from feeling bolted on. */
  readonly lagSeconds: number;
}

export type ViewKind = 'first-person' | 'chase';
export type LocomotionKind = 'walker' | 'flier';

/**
 * How an animal carries itself on the ground, in degrees of body tilt above the horizontal (0 level, 90 upright).
 * Every number is optional: the body module uses its own default for a missing one.
 */
export interface PostureConfig {
  readonly standPitchDeg?: number;
  readonly walkPitchDeg?: number;
  readonly runPitchDeg?: number;
  readonly stanceSplayDeg?: number;
}

export interface FormAsset {
  /** Folder under `assets/`, and under `public/assets/` after `pnpm assets:prepare`. */
  readonly folder: string;
  readonly model: string;
  /** Source icon file in the folder (a game-icons.net SVG). `assets:prepare` recolours it to `/assets/ui/<formId>.svg` for the transform wheel. */
  readonly icon?: string;
  /** Further files the body uses (for example skin pictures), by role, as paths inside the folder. Copied with the model. */
  readonly files?: Readonly<Record<string, string>>;
}

/** Everything about one form that is data. Behavior lives in the modules that the registry maps `locomotion` and `dive` to. */
export interface FormSpec {
  readonly id: FormId;
  /** Standing height in metres. */
  readonly heightMeters: number;
  /** Hit volumes already scaled for `REFERENCE_ACTOR_HEIGHT`, which is how `findActorHit` expects them. */
  readonly hitbox: ActorHitbox;
  /** Height that is aimed at, as a share of `heightMeters`. */
  readonly aimHeightRatio: number;
  readonly canFire: boolean;
  /** False when Space does nothing on the ground (an animal that leaps or bites instead). Default true. */
  readonly canJump?: boolean;
  readonly view: ViewKind;
  readonly ground: MovementConfig;
  readonly locomotion: LocomotionKind;
  /** Whether the body turns to face where it moves on the ground (an animal) or keeps the aim heading (the soldier). */
  readonly turnsToMove: boolean;
  /** The controls of the form, as a line for the HUD. The transform key is added by the game. */
  readonly keyHint: string;
  /** How fast a chase-view animal turns to face where it walks on the ground (degrees per second). Default 540. */
  readonly turnRateDegPerSec?: number;
  /**
   * A standing animal asked to walk more than this many degrees away from where it faces first turns on the spot
   * (at `turnRateDegPerSec`, without moving), then walks. Without it, it turns while it walks.
   */
  readonly turnInPlaceAboveDeg?: number;
  /** A jump also pushes the animal forward, where it faces, at least this fast (m/s). Keep `airAcceleration` low so it carries. */
  readonly jumpForwardSpeed?: number;
  /** After landing from a jump the animal stays put this long (seconds), the keys ignored: its landing plays. */
  readonly jumpLandSeconds?: number;
  /** The jump key first crouches the animal this long (seconds) on the spot, the keys ignored; then it leaves the ground. */
  readonly jumpWindupSeconds?: number;
  readonly jumpCharge?: JumpChargeConfig;
  readonly flight?: FlightConfig;
  readonly dive?: DiveConfig;
  /** A walker with a bite uses Space for it instead of jumping. */
  readonly bite?: BiteConfig;
  readonly slam?: SlamConfig;
  readonly chase?: ChaseConfig;
  readonly posture?: PostureConfig;
  readonly asset?: FormAsset;
}

export interface TransformSettings {
  readonly lockSeconds: number;
  readonly effectSeconds: number;
  readonly cameraBlendSeconds: number;
}

export interface FormsConfig {
  readonly transform: TransformSettings;
  /** In the order that the transform key cycles through. The soldier is always first. */
  readonly forms: readonly FormSpec[];
}

export interface FormsConfigError {
  readonly key: string;
  readonly message: string;
}

export const DEFAULT_TRANSFORM_SETTINGS: TransformSettings = Object.freeze({ lockSeconds: 0.5, effectSeconds: 0.6, cameraBlendSeconds: 0.5 });

/** The built-in soldier. It needs no entry in `config/forms.json`, so the game works without the file. */
export function createSoldierSpec(ground: MovementConfig): FormSpec {
  return Object.freeze({
    id: SOLDIER_FORM,
    heightMeters: REFERENCE_ACTOR_HEIGHT,
    hitbox: DEFAULT_ACTOR_HITBOX,
    aimHeightRatio: 1.2 / REFERENCE_ACTOR_HEIGHT,
    canFire: true,
    view: 'first-person' as const,
    ground,
    locomotion: 'walker' as const,
    turnsToMove: false,
    keyHint: 'LMB fire  RMB aim  R reload  Shift sprint',
  });
}

const positive = (max: number) => z.number().positive().max(max);
const nonNegative = (max: number) => z.number().min(0).max(max);

const hitboxSchema = z.strictObject({
  bodyRadius: positive(2),
  bodyBottom: nonNegative(3),
  bodyTop: positive(3),
  headCenter: positive(3),
  headRadius: positive(1),
});

const flightSchema = z.strictObject({
  flapSpeed: positive(60),
  glideSpeed: positive(60),
  glideBoost: nonNegative(30),
  glideBrake: nonNegative(30),
  stallSpeed: nonNegative(30),
  strafeSpeed: positive(60),
  accel: positive(200),
  glideAccel: positive(200),
  pitchSpeedGain: nonNegative(100),
  turnRateDegPerSec: positive(720),
  glideSinkRate: nonNegative(20),
  maxClimbDeg: z.number().min(0).max(89),
  maxDiveDeg: z.number().min(0).max(89),
  maxHeightAboveGround: positive(500),
  takeoffSeconds: positive(10),
  takeoffExitSpeed: positive(60),
  takeoffClimbSpeed: nonNegative(30),
  landSeconds: positive(10),
  landStartHeight: positive(20),
  landMinDescent: nonNegative(50),
  glideFlapMinSeconds: positive(600),
  glideFlapMaxSeconds: positive(600),
  glideFlapSeconds: positive(10),
  startsInFlight: z.boolean(),
  startLift: nonNegative(50),
  soarSeconds: nonNegative(10),
  soarClimbSpeed: nonNegative(30),
}).refine((f) => f.glideFlapMaxSeconds >= f.glideFlapMinSeconds, { path: ['glideFlapMaxSeconds'], message: 'must be at least glideFlapMinSeconds' });

const diveSchema = z.strictObject({
  cooldownSeconds: nonNegative(600),
  speed: positive(100),
  accel: positive(500),
  damage: positive(100000),
  maxSeconds: positive(10),
  minHeightAboveGround: nonNegative(100),
  startMeters: positive(200),
  maxMeters: positive(200),
  radius: positive(20),
  pullOutHeight: nonNegative(20),
  exitSpeedFactor: z.number().min(0).max(1),
  pullUpSeconds: nonNegative(10),
  pullUpDeg: z.number().min(0).max(89),
  pullUpSpeed: positive(100),
}).refine((d) => d.startMeters <= d.maxMeters, { path: ['startMeters'], message: 'must not be more than maxMeters' });

const biteSchema = z.strictObject({
  cooldownSeconds: nonNegative(600),
  damage: nonNegative(100000),
  venomPerSecond: nonNegative(100000),
  lungeSeconds: positive(5),
  reach: positive(10),
  heightRatio: z.number().min(0).max(1),
  strike: z
    .strictObject({ hitFromSeconds: nonNegative(5), hitToSeconds: positive(5), seconds: positive(5) })
    .refine((s) => s.hitFromSeconds < s.hitToSeconds && s.hitToSeconds <= s.seconds, { message: 'the strike needs hitFromSeconds < hitToSeconds <= seconds' }),
  charge: z.strictObject({ maxLungeMeters: positive(50) }).optional(),
});

/** The bite as read from the file, without an absent charge written as `undefined`. */
function freezeBite(data: z.infer<typeof biteSchema>): BiteConfig {
  const { charge, strike, ...rest } = data;
  return Object.freeze({ ...rest, strike: Object.freeze({ ...strike }), ...(charge === undefined ? {} : { charge: Object.freeze({ ...charge }) }) });
}

const slamSchema = z.strictObject({ damage: positive(100000), radius: positive(20) });

const formSchema = z
  .strictObject({
    heightMeters: z.number().min(0.2).max(5),
    view: z.enum(['first-person', 'chase']),
    canFire: z.boolean(),
    canJump: z.boolean().optional(),
    aimHeightRatio: z.number().min(0.05).max(1),
    locomotion: z.enum(['walker', 'flier']),
    keyHint: z.string().max(120).default(''),
    turnRateDegPerSec: z.number().min(10).max(1080).optional(),
    turnInPlaceAboveDeg: z.number().min(1).max(180).optional(),
    jumpForwardSpeed: z.number().min(0).max(50).optional(),
    jumpLandSeconds: z.number().min(0).max(5).optional(),
    jumpWindupSeconds: z.number().min(0).max(2).optional(),
    jumpCharge: z
      .strictObject({ windupSeconds: positive(2), minForwardSpeed: nonNegative(50), minJumpHeight: positive(50), maxForwardSpeed: nonNegative(50), maxJumpHeight: positive(50), landSeconds: z.number().min(0).max(5), cooldownSeconds: nonNegative(600).optional() })
      .refine((c) => c.maxForwardSpeed >= c.minForwardSpeed && c.maxJumpHeight >= c.minJumpHeight, { message: 'the farthest leap must not be smaller than the nearest' })
      .optional(),
    asset: z
      .strictObject({
        folder: z.string().min(1),
        model: z.string().min(1),
        icon: z.string().min(1).optional(),
        files: z.record(z.string().regex(/^[a-z][a-zA-Z0-9-]{0,31}$/), z.string().min(1).regex(/^[^.][^:]*$/, 'a path inside the folder')).optional(),
      })
      .optional(),
    posture: z
      .strictObject({
        standPitchDeg: z.number().min(0).max(89).optional(),
        walkPitchDeg: z.number().min(0).max(89).optional(),
        runPitchDeg: z.number().min(0).max(89).optional(),
        stanceSplayDeg: z.number().min(0).max(40).optional(),
      })
      .optional(),
    hitbox: hitboxSchema,
    ground: z.record(z.string(), z.number()),
    flight: flightSchema.optional(),
    dive: diveSchema.optional(),
    bite: biteSchema.optional(),
    slam: slamSchema.optional(),
    chase: z
      .strictObject({
        distance: positive(50),
        height: z.number().min(-5).max(10),
        groundDistance: positive(50),
        groundHeight: z.number().min(-5).max(10),
        groundMaxPitchDeg: z.number().min(-89).max(89),
        followSeconds: positive(5),
        lagSeconds: z.number().min(0).max(2),
      })
      .optional(),
  })
  .refine((f) => f.locomotion !== 'flier' || f.flight !== undefined, { path: ['flight'], message: 'a flier needs a flight section' })
  .refine((f) => f.view !== 'chase' || f.chase !== undefined, { path: ['chase'], message: 'a chase view needs a chase section' })
  .refine((f) => f.bite === undefined || f.locomotion === 'walker', { path: ['bite'], message: 'only a walker can bite' })
  .refine((f) => f.jumpCharge === undefined || f.bite === undefined, { path: ['jumpCharge'], message: 'the fire button is either the bite or the leap, not both' });

const fileSchema = z.strictObject({
  transform: z.strictObject({ lockSeconds: nonNegative(10), effectSeconds: positive(10), cameraBlendSeconds: nonNegative(10) }).optional(),
  forms: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,31}$/), formSchema),
});

const issues = (error: z.ZodError): readonly FormsConfigError[] =>
  error.issues.map((issue) => ({ key: issue.path.length > 0 ? issue.path.map(String).join('.') : '(root)', message: issue.message }));

/**
 * Validates the parsed `config/forms.json` and returns the transformation settings and every form, the soldier first.
 * `soldierGround` is the movement config the game already uses for the soldier.
 */
export function resolveFormsConfig(raw: unknown, soldierGround: MovementConfig): Result<FormsConfig, readonly FormsConfigError[]> {
  const parsed = fileSchema.safeParse(raw ?? { forms: {} });
  if (!parsed.success) return err(issues(parsed.error));
  const forms: FormSpec[] = [createSoldierSpec(soldierGround)];
  const problems: FormsConfigError[] = [];
  for (const [id, data] of Object.entries(parsed.data.forms)) {
    if (id === SOLDIER_FORM) {
      problems.push({ key: `forms.${id}`, message: 'the soldier is built in and cannot be redefined' });
      continue;
    }
    const ground = resolveMovementConfig(data.ground);
    if (!ground.ok) {
      for (const problem of ground.error) problems.push({ key: `forms.${id}.ground.${problem.key}`, message: problem.message });
      continue;
    }
    const k = REFERENCE_ACTOR_HEIGHT / data.heightMeters;
    forms.push(
      Object.freeze({
        id,
        heightMeters: data.heightMeters,
        // `findActorHit` scales the volumes by height / REFERENCE_ACTOR_HEIGHT, so they are stored for the reference height.
        hitbox: Object.freeze({
          bodyRadius: data.hitbox.bodyRadius * k,
          bodyBottom: data.hitbox.bodyBottom * k,
          bodyTop: data.hitbox.bodyTop * k,
          headCenter: data.hitbox.headCenter * k,
          headRadius: data.hitbox.headRadius * k,
        }),
        aimHeightRatio: data.aimHeightRatio,
        canFire: data.canFire,
        ...(data.canJump === undefined ? {} : { canJump: data.canJump }),
        view: data.view,
        ground: ground.value,
        locomotion: data.locomotion,
        // An animal seen from behind (or in the air) faces where it moves; only a first-person walker keeps the aim heading.
        turnsToMove: data.locomotion === 'flier' || data.view === 'chase',
        keyHint: data.keyHint,
        ...(data.turnRateDegPerSec === undefined ? {} : { turnRateDegPerSec: data.turnRateDegPerSec }),
        ...(data.turnInPlaceAboveDeg === undefined ? {} : { turnInPlaceAboveDeg: data.turnInPlaceAboveDeg }),
        ...(data.jumpForwardSpeed === undefined ? {} : { jumpForwardSpeed: data.jumpForwardSpeed }),
        ...(data.jumpLandSeconds === undefined ? {} : { jumpLandSeconds: data.jumpLandSeconds }),
        ...(data.jumpWindupSeconds === undefined ? {} : { jumpWindupSeconds: data.jumpWindupSeconds }),
        ...(data.jumpCharge ? { jumpCharge: Object.freeze({ ...data.jumpCharge }) } : {}),
        ...(data.flight ? { flight: Object.freeze({ ...data.flight }) } : {}),
        ...(data.dive ? { dive: Object.freeze({ ...data.dive }) } : {}),
        ...(data.bite ? { bite: freezeBite(data.bite) } : {}),
        ...(data.slam ? { slam: Object.freeze({ ...data.slam }) } : {}),
        ...(data.chase ? { chase: Object.freeze({ ...data.chase }) } : {}),
        ...(data.asset
          ? {
              asset: Object.freeze({
                folder: data.asset.folder,
                model: data.asset.model,
                ...(data.asset.icon === undefined ? {} : { icon: data.asset.icon }),
                ...(data.asset.files === undefined ? {} : { files: Object.freeze({ ...data.asset.files }) }),
              }),
            }
          : {}),
        ...(data.posture ? { posture: Object.freeze(stripUndefined(data.posture)) } : {}),
      }),
    );
  }
  if (problems.length > 0) return err(problems);
  return ok(
    Object.freeze({
      transform: Object.freeze({ ...DEFAULT_TRANSFORM_SETTINGS, ...(parsed.data.transform ?? {}) }),
      forms: Object.freeze(forms),
    }),
  );
}

/** Leaves out the keys that were not given, so an optional number is either a number or absent. */
function stripUndefined(source: Record<string, number | undefined>): PostureConfig {
  const result: Record<string, number> = {};
  for (const [key, value] of Object.entries(source)) if (value !== undefined) result[key] = value;
  return result;
}
