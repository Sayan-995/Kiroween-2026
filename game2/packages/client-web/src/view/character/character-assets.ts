import { REFERENCE_ACTOR_HEIGHT } from '@game2/sim';
import { AnimationClip, AnimationMixer, Box3, DefaultLoadingManager, Group } from 'three';
import type { KeyframeTrack, Mesh, MeshPhongMaterial, Object3D, SkinnedMesh } from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { RiflePlacement } from './rifle-prop.js';

export const CLIP_IDS = [
  'idle',
  'fire',
  'walk',
  'run',
  'walkBack',
  'runBack',
  'strafeLeft',
  'strafeRight',
  'jumpForward',
  'jumpBackward',
  'death',
] as const;
export type ClipId = (typeof CLIP_IDS)[number];

/** The content of `manifest.json`, written by `pnpm assets:prepare` from `config/tpp-assets.json`. */
export interface CharacterManifest {
  readonly model: string;
  /** Share of the texture colour that is always visible, whatever the light (0 to 3; 1 is the plain texture colour). Lifts a dark model to match the scene. */
  readonly selfLight: number;
  /** Where the rifle sits in the right-hand bone's space; measured per rig and pose, see rifle-prop.ts. */
  readonly rifleGrip: RiflePlacement;
  readonly clips: Readonly<Record<ClipId, string>>;
}

/** One animation, split so that the legs and the upper body can play different clips. */
export interface PreparedClip {
  /** Hips and legs. Looping clips have their sideways and forward hips travel removed. */
  readonly lower: AnimationClip;
  /** Spine, arms, head and fingers. */
  readonly upper: AnimationClip;
  /** Distance the original clip moves the character per second, in metres. 0 when the hips stay in place. */
  readonly speed: number;
}

export interface CharacterInstance {
  /** Add this to the scene. Its origin is at the feet and the character looks along +Z. */
  readonly root: Group;
  /** The skeleton and meshes that the animation mixer drives. */
  readonly model: Object3D;
}

export interface CharacterAssets {
  readonly manifest: CharacterManifest;
  /** Metres per model unit when the character is REFERENCE_ACTOR_HEIGHT tall. A taller actor is scaled up from this. */
  readonly scale: number;
  readonly clips: Readonly<Record<ClipId, PreparedClip>>;
  /** Makes one more copy of the character with its own skeleton. Geometry, textures and clips are shared. */
  instantiate(): CharacterInstance;
}

/** Bones of the hips and legs. Everything else belongs to the upper body. */
const LOWER_BODY = /^mixamorig(Hips|(Left|Right)(UpLeg|Leg|Foot|ToeBase|Toe_End))\./;
const HIPS_POSITION = /^mixamorigHips\.position$/;
/** The death clip keeps the hips travel: the character stumbles and falls where it ends. */
const keepsRootMotion = (id: ClipId): boolean => id === 'death';

function parseAxis(raw: unknown, what: string): readonly [number, number, number] {
  if (!Array.isArray(raw) || raw.length !== 3 || raw.some((n) => typeof n !== 'number' || !Number.isFinite(n))) {
    throw new Error(`Invalid character manifest: ${what} must be three numbers`);
  }
  return [raw[0] as number, raw[1] as number, raw[2] as number];
}

function parseGrip(raw: unknown): RiflePlacement {
  if (typeof raw !== 'object' || raw === null) throw new Error('Invalid character manifest: rifleGrip must be an object');
  const grip = raw as Record<string, unknown>;
  const axes = grip['axes'];
  if (typeof axes !== 'object' || axes === null) throw new Error('Invalid character manifest: rifleGrip.axes must be an object');
  const a = axes as Record<string, unknown>;
  return {
    position: parseAxis(grip['position'], 'rifleGrip.position'),
    axes: { x: parseAxis(a['x'], 'rifleGrip.axes.x'), y: parseAxis(a['y'], 'rifleGrip.axes.y'), z: parseAxis(a['z'], 'rifleGrip.axes.z') },
  };
}

export function parseCharacterManifest(raw: unknown): CharacterManifest {
  const fail = (what: string): never => {
    throw new Error(`Invalid character manifest: ${what}`);
  };
  if (typeof raw !== 'object' || raw === null) return fail('not an object');
  const record = raw as Record<string, unknown>;
  const clips = record['clips'];
  if (typeof record['model'] !== 'string') fail('model must be a string');
  if (typeof clips !== 'object' || clips === null) return fail('clips must be an object');
  if (typeof record['selfLight'] !== 'number' || record['selfLight'] < 0 || record['selfLight'] > 3) fail('selfLight must be a number from 0 to 3');
  const grip = parseGrip(record['rifleGrip']);
  const files = clips as Record<string, unknown>;
  const result: Partial<Record<ClipId, string>> = {};
  for (const id of CLIP_IDS) {
    const file = files[id];
    if (typeof file !== 'string') fail(`clips.${id} must be a file name`);
    result[id] = file as string;
  }
  return { model: record['model'] as string, selfLight: record['selfLight'] as number, rifleGrip: grip, clips: result as Record<ClipId, string> };
}

function subClip(clip: AnimationClip, name: string, keep: (track: KeyframeTrack) => boolean, edit?: (track: KeyframeTrack) => void): AnimationClip {
  const tracks = clip.tracks.filter(keep).map((track) => {
    const copy = track.clone();
    edit?.(copy);
    return copy;
  });
  return new AnimationClip(name, clip.duration, tracks);
}

/** Horizontal distance the hips travel over the clip, in model units per second. */
function hipsSpeed(clip: AnimationClip): number {
  const track = clip.tracks.find((t) => HIPS_POSITION.test(t.name));
  if (track === undefined || track.times.length < 2 || clip.duration <= 0) return 0;
  const v = track.values;
  const last = track.times.length - 1;
  const fx = v[0] ?? 0;
  const fz = v[2] ?? 0;
  const lx = v[last * 3] ?? 0;
  const lz = v[last * 3 + 2] ?? 0;
  return Math.hypot(lx - fx, lz - fz) / clip.duration;
}

/** Holds the hips at their first sideways and forward position, so the clip plays in place. Height is kept. */
function pinHipsToFirstFrame(track: KeyframeTrack): void {
  const v = track.values;
  const x = v[0] ?? 0;
  const z = v[2] ?? 0;
  for (let i = 0; i < v.length; i += 3) {
    v[i] = x;
    v[i + 2] = z;
  }
}

function prepareClip(id: ClipId, source: AnimationClip, scale: number): PreparedClip {
  const inPlace = !keepsRootMotion(id);
  const lower = subClip(
    source,
    `${id}.lower`,
    (track) => LOWER_BODY.test(track.name),
    inPlace
      ? (track): void => {
          if (HIPS_POSITION.test(track.name)) pinHipsToFirstFrame(track);
        }
      : undefined,
  );
  const upper = subClip(source, `${id}.upper`, (track) => !LOWER_BODY.test(track.name));
  return { lower, upper, speed: inPlace ? hipsSpeed(source) * scale : 0 };
}

/** The FBX textures are dark and the model is lit like the terrain; this adds some light of its own and takes the shine away. */
function brightenMaterials(model: Object3D, selfLight: number): void {
  model.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.isMesh !== true) return;
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      const phong = material as MeshPhongMaterial;
      if (phong.isMeshPhongMaterial !== true) continue;
      if (phong.map !== null) phong.emissiveMap = phong.map;
      phong.emissive.setScalar(selfLight);
      phong.specular.setScalar(0.05);
      phong.shininess = 10;
    }
  });
}

/** Lowest point of the model, in model units, with the first frame of the idle clip applied. Falls back to the bind pose value. */
function idleFeetY(template: Object3D, idle: AnimationClip | undefined, bindPoseMinY: number): number {
  if (idle === undefined) return bindPoseMinY;
  const probe = clone(template);
  const mixer = new AnimationMixer(probe);
  mixer.clipAction(idle).play();
  mixer.update(0);
  probe.updateMatrixWorld(true);
  const posed = new Box3().setFromObject(probe, true);
  mixer.stopAllAction();
  return Number.isFinite(posed.min.y) ? posed.min.y : bindPoseMinY;
}

export interface LoadCharacterOptions {
  /** Prefix of the prepared character files, for example `/assets/tpp`. */
  readonly baseUrl: string;
}

/** Loads the model and every clip once. Call `instantiate()` for each character that is drawn. */
export async function loadCharacterAssets({ baseUrl }: LoadCharacterOptions): Promise<CharacterAssets> {
  // Through three's loading manager, like the models, so the file is read from a downloaded asset pack when one holds it.
  const response = await fetch(DefaultLoadingManager.resolveURL(`${baseUrl}/manifest.json`));
  if (!response.ok) throw new Error(`Could not load ${baseUrl}/manifest.json (HTTP ${response.status}). Run "pnpm assets:prepare".`);
  const manifest = parseCharacterManifest(await response.json());
  const loader = new FBXLoader();
  const url = (file: string): string => `${baseUrl}/${encodeURIComponent(file)}`;

  const [template, sources] = await Promise.all([
    loader.loadAsync(url(manifest.model)),
    Promise.all(
      CLIP_IDS.map(async (id) => {
        const group = await loader.loadAsync(url(manifest.clips[id]));
        const clip = group.animations[0];
        if (clip === undefined) throw new Error(`${manifest.clips[id]} has no animation`);
        return clip;
      }),
    ),
  ]);
  // The FBX has no unit conversion: the soldier is about 3,650 units tall. Scale it once, at draw time.
  const bounds = new Box3().setFromObject(template, true);
  const height = bounds.max.y - bounds.min.y;
  if (!(height > 0)) throw new Error('The character model has no height');
  const scale = REFERENCE_ACTOR_HEIGHT / height;
  brightenMaterials(template, manifest.selfLight);

  const clips = {} as Record<ClipId, PreparedClip>;
  CLIP_IDS.forEach((id, index) => {
    const source = sources[index];
    if (source === undefined) throw new Error(`Missing clip ${id}`);
    clips[id] = prepareClip(id, source, scale);
  });

  // The feet are measured in the idle pose, not the bind pose: the clips set the hips height, and it can differ from the bind pose.
  const idleSource = sources[CLIP_IDS.indexOf('idle')];
  const feetOffset = -idleFeetY(template, idleSource, bounds.min.y) * scale;

  return {
    manifest,
    scale,
    clips,
    instantiate(): CharacterInstance {
      const model = clone(template);
      model.traverse((object) => {
        const skinned = object as SkinnedMesh;
        const mesh = object as Mesh;
        // The animated pose can leave the bind-pose bounding box (the death fall does), so never cull.
        if (skinned.isSkinnedMesh === true || mesh.isMesh === true) mesh.frustumCulled = false;
      });
      const holder = new Group();
      const scaler = new Group();
      scaler.scale.setScalar(scale);
      scaler.position.y = feetOffset;
      scaler.add(model);
      holder.add(scaler);
      return { root: holder, model };
    },
  };
}
