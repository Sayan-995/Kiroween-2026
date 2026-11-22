import {
  AdditiveBlending,
  AnimationMixer,
  Box3,
  CanvasTexture,
  DefaultLoadingManager,
  Euler,
  Group,
  LoadingManager,
  LoopOnce,
  Matrix4,
  MeshStandardMaterial,
  PointLight,
  Quaternion,
  Sprite,
  SpriteMaterial,
  TextureLoader,
  Vector3,
} from 'three';
import type { AnimationAction, AnimationClip, Material, Mesh, MeshPhongMaterial, Object3D, SkinnedMesh, Texture } from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { DeferredTextureLoader } from './texture-source.js';
import type { TextureSource } from './texture-source.js';
import { DEFAULT_VIEWMODEL_ANIMATIONS } from './viewmodel-animations.js';
import type { ViewmodelAnimations } from './viewmodel-animations.js';
import { VIEWMODEL_PLACEMENT } from './viewmodel-placement.js';
import type { ViewmodelPlacement } from './viewmodel-placement.js';

export interface ViewmodelMotion {
  /** Horizontal speed in m/s. */
  readonly speed: number;
  readonly sprinting: boolean;
  readonly grounded: boolean;
  /** Right mouse button held: raise the iron sights to the eye. */
  readonly aiming: boolean;
}

export interface Viewmodel {
  /** Add this to the weapon layer's scene. The weapon camera sits at the origin and looks along -Z. */
  readonly root: Object3D;
  readonly clipNames: readonly string[];
  /** 0 at the hip, 1 with the sights at the eye. */
  readonly aimAmount: number;
  update(deltaSeconds: number, motion: ViewmodelMotion): void;
  /** Plays the shot animation, the recoil and the muzzle flash. */
  onShot(): void;
  /** Plays the reload animation stretched to last `seconds`. */
  startReload(seconds: number): void;
}

export interface ViewmodelDeps {
  readonly warn: (message: string) => void;
  readonly placement?: ViewmodelPlacement;
  readonly animations?: ViewmodelAnimations;
  /** Source of the compressed textures. Without it the FBX loads its plain pictures itself. */
  readonly textures?: TextureSource;
}

/**
 * Without a sprint clip the weapon is lowered and turned with these offsets. The turn is around the middle of the
 * rifle, so the arms stay in frame; turning around the camera swings the open sleeve ends into view.
 * Position is in view space, scaled by the rifle length; rotation is in radians.
 */
const SPRINT_POSITION = { x: 0, y: -0.06, z: 0.01 };
const SPRINT_ROTATION = { x: -0.1, y: 0.12, z: 0.18 };
/** How fast the sights come up and go down (per second); 14 reaches 90 % in about 160 ms. */
const AIM_RATE = 14;
/** Share of the walking bob and the recoil push that aiming removes. */
const AIM_STEADINESS = 0.8;
const FLASH_SECONDS = 0.05;
const FADE_SECONDS = 0.08;

function createFlashTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,230,1)');
    gradient.addColorStop(0.35, 'rgba(255,190,80,0.8)');
    gradient.addColorStop(1, 'rgba(255,120,20,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new CanvasTexture(canvas);
}

/**
 * Replaces the FBX Phong materials listed in the placement with standard materials that use the pack's PBR textures.
 * `textureLoader` is a plain loader, or a `DeferredTextureLoader` whose stand-ins `TextureSource.resolveDeferred` fills in later.
 */
function applyStandardMaterials(model: Object3D, placement: ViewmodelPlacement, texturesUrl: string, textureLoader: { load(url: string): Texture }): void {
  const textures = new Map<string, Texture>();
  const texture = (file: string | undefined): Texture | null => {
    if (file === undefined) return null;
    const cached = textures.get(file);
    if (cached !== undefined) return cached;
    const loaded = textureLoader.load(new URL(file, texturesUrl).href);
    textures.set(file, loaded);
    return loaded;
  };
  const converted = new Map<Material, Material>();
  const convert = (material: Material): Material => {
    const maps = placement.materials[material.name];
    if (maps === undefined) return material;
    const done = converted.get(material);
    if (done !== undefined) return done;
    const old = material as MeshPhongMaterial;
    const metalnessMap = texture(maps.metalness);
    const roughnessMap = texture(maps.roughness);
    const next = new MeshStandardMaterial({
      name: old.name,
      map: old.map,
      normalMap: texture(maps.normal),
      metalnessMap,
      roughnessMap,
      metalness: metalnessMap === null ? 0 : 1,
      roughness: roughnessMap === null ? 0.8 : 1,
    });
    old.dispose();
    converted.set(material, next);
    return next;
  };
  model.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.isMesh !== true) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(convert) : convert(mesh.material);
  });
}

/** Loads the first-person rifle with its arms, fixes the rifle skin, and wires the clips. */
export async function loadViewmodel(url: string, deps: ViewmodelDeps): Promise<Viewmodel> {
  const placement = deps.placement ?? VIEWMODEL_PLACEMENT;
  const animations = deps.animations ?? DEFAULT_VIEWMODEL_ANIMATIONS;
  // The FBX names its textures by absolute paths on the author's machine; the loader keeps the file names only.
  const texturesUrl = new URL('textures/', new URL(url, location.href)).href;
  // With a texture source, the FBX's own pictures are not fetched while parsing; they are loaded afterwards, compressed when possible.
  const manager = new LoadingManager();
  // Same URLs as every other loader, so the weapon is read from a downloaded asset pack when one holds it.
  manager.setURLModifier((url) => DefaultLoadingManager.resolveURL(url));
  const deferred = deps.textures === undefined ? undefined : new DeferredTextureLoader(manager);
  if (deferred !== undefined) manager.addHandler(/\.(png|jpe?g)$/i, deferred);
  const loader = new FBXLoader(manager).setResourcePath(texturesUrl);
  const model = await loader.loadAsync(url);
  model.scale.setScalar(placement.modelScale);
  applyStandardMaterials(model, placement, texturesUrl, deferred ?? new TextureLoader());
  if (deps.textures !== undefined) await deps.textures.resolveDeferred(model);

  const rifleMeshes: SkinnedMesh[] = [];
  model.traverse((object) => {
    if (placement.hiddenNodes.includes(object.name)) object.visible = false;
    if ((object as { isMesh?: boolean }).isMesh === true) object.frustumCulled = false;
    if (placement.rifleMeshes.includes(object.name)) rifleMeshes.push(object as SkinnedMesh);
  });
  // The magazine and trigger meshes are children of the rifle body, so the loader applies the body's transform to them twice.
  // Their vertices are in the body's frame: give them the body's node transform and bind matrix.
  const rifleBody = rifleMeshes.find((m) => m.name === placement.rifleMeshes[0]);
  if (rifleBody !== undefined) {
    const bodyParent = rifleBody.parent;
    for (const mesh of rifleMeshes) {
      if (mesh === rifleBody) continue;
      bodyParent?.add(mesh);
      mesh.position.copy(rifleBody.position);
      mesh.quaternion.copy(rifleBody.quaternion);
      mesh.scale.copy(rifleBody.scale);
      mesh.bind(mesh.skeleton, rifleBody.bindMatrix);
    }
  }

  const cameraBone = model.getObjectByName(placement.cameraBone);
  const targetBone = model.getObjectByName(placement.cameraTargetBone);
  const rifleBone = model.getObjectByName(placement.rifleBone);
  if (cameraBone === undefined || targetBone === undefined || rifleBone === undefined) {
    throw new Error(`The weapon file is missing the bones ${placement.cameraBone}, ${placement.cameraTargetBone} or ${placement.rifleBone}`);
  }

  // The weapon camera is at the origin. `aligned` moves the model so that its camera bone is there too.
  const root = new Group();
  const sway = new Group();
  const aligned = new Group();
  aligned.matrixAutoUpdate = false;
  sway.position.set(...placement.offset);
  aligned.add(model);
  sway.add(aligned);
  root.add(sway);

  const clips: readonly AnimationClip[] = model.animations;
  // Several objects can have a clip of the same name (the FBX has "BARREL.001|Reload" with no tracks next to
  // "Armature|Reload"), so the match that animates the most tracks wins.
  const clipNamed = (name: string): AnimationClip | undefined =>
    clips
      .filter((c) => c.name === name || c.name.endsWith(`|${name}`))
      .reduce<AnimationClip | undefined>((best, c) => (best === undefined || c.tracks.length > best.tracks.length ? c : best), undefined);
  const mixer = new AnimationMixer(model);
  const actions = new Map<string, AnimationAction>();
  const actionFor = (name: string | null): AnimationAction | undefined => {
    if (name === null) return undefined;
    const cached = actions.get(name);
    if (cached !== undefined) return cached;
    const clip = clipNamed(name);
    if (clip === undefined) {
      deps.warn(`The weapon file has no "${name}" clip`);
      return undefined;
    }
    const action = mixer.clipAction(clip);
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    actions.set(name, action);
    return action;
  };
  let current: AnimationAction | undefined;
  const play = (name: string | null, timeScale = 1): void => {
    const action = actionFor(name);
    if (action === undefined) return;
    if (current !== undefined && current !== action) current.fadeOut(FADE_SECONDS);
    action.timeScale = timeScale;
    action.reset().fadeIn(FADE_SECONDS).play();
    current = action;
  };

  // The view sits at the camera bone. Its base direction is camera bone -> target bone, turned by `aimOffset`
  // (measured once below) so that the view looks along the rifle like a hip-fire view.
  const cameraWorld = new Vector3();
  const targetWorld = new Vector3();
  const lookMatrix = new Matrix4();
  const baseRotation = new Quaternion();
  const aimOffset = new Quaternion();
  const viewMatrix = new Matrix4();
  const UNIT = new Vector3(1, 1, 1);
  // The bones are measured as if the sway group were at its rest offset, so that the sway (sprint, bob, aiming)
  // moves the weapon instead of feeding back into the camera alignment.
  const restSway = new Matrix4().makeTranslation(...placement.offset);
  const toRestSway = new Matrix4();
  // While loading, the sway group has not been placed yet (identity), and the hip framing below is measured that way.
  let placed = false;
  const align = (): void => {
    aligned.matrix.identity();
    aligned.updateMatrixWorld(true);
    if (placed) toRestSway.copy(sway.matrixWorld).invert().premultiply(restSway);
    else toRestSway.identity();
    cameraBone.getWorldPosition(cameraWorld).applyMatrix4(toRestSway);
    targetBone.getWorldPosition(targetWorld).applyMatrix4(toRestSway);
    lookMatrix.lookAt(cameraWorld, targetWorld, new Vector3(0, 1, 0));
    baseRotation.setFromRotationMatrix(lookMatrix).multiply(aimOffset);
    viewMatrix.compose(cameraWorld, baseRotation, UNIT);
    aligned.matrix.copy(viewMatrix).invert();
    aligned.updateMatrixWorld(true);
  };

  // Measure in the aiming pose (first frame of the shot clip).
  play(animations.shoot ?? animations.draw);
  mixer.update(0);
  align();
  const rifleBox = rifleBody === undefined ? new Box3() : new Box3().setFromObject(rifleBody, true);
  const rifleSize = rifleBox.isEmpty() ? 0.5 : rifleBox.getSize(new Vector3()).length();
  // Front end of the rifle in view space (the view looks along -Z, so the front is at the smallest z).
  const muzzleView = rifleBox.isEmpty()
    ? new Vector3(0, 0, -0.5)
    : new Vector3((rifleBox.min.x + rifleBox.max.x) / 2, rifleBox.max.y - (rifleBox.max.y - rifleBox.min.y) * 0.15, rifleBox.min.z);
  // Look a little above and to the left of the muzzle, so the rifle sits low on the right like a hip-fire view.
  const aimPoint = muzzleView
    .clone()
    .add(new Vector3(-placement.aimRight * rifleSize, placement.aimAbove * rifleSize, 0));
  aimOffset.setFromUnitVectors(new Vector3(0, 0, -1), aimPoint.clone().normalize());
  align();
  play(animations.draw);
  mixer.update(0);
  align();
  // The sprint pose turns around this point (the middle of the rifle in the aiming pose, in view space).
  const sprintPivot = rifleBox.isEmpty() ? new Vector3(0, -0.05, -0.15) : rifleBox.getCenter(new Vector3()).applyQuaternion(aimOffset.clone().invert());
  const sprintTurn = new Quaternion();
  const sprintEuler = new Euler();
  const pivotShift = new Vector3();

  // Muzzle flash at the front end of the rifle.
  const flash = new Sprite(new SpriteMaterial({ map: createFlashTexture(), blending: AdditiveBlending, depthTest: false, transparent: true }));
  const flashLight = new PointLight(0xffb050, 0, rifleSize * 6);
  const muzzleLocal = rifleBone.worldToLocal(muzzleView.clone());
  const boneScale = rifleBone.getWorldScale(new Vector3()).x;
  flash.position.copy(muzzleLocal);
  flash.scale.setScalar((rifleSize * placement.flashSizeOfRifle) / Math.max(boneScale, 1e-6));
  flash.visible = false;
  flashLight.position.copy(muzzleLocal);
  rifleBone.add(flash, flashLight);

  // Aiming down the sights: the sway transform that puts the rear aperture and the front post tip on the view axis.
  const rearSight = new Vector3(...placement.rearSight);
  const frontSight = new Vector3(...placement.frontSight);
  const sightEye = new Vector3(0, 0, -placement.sightEyeDistance * rifleSize);
  const FORWARD = new Vector3(0, 0, -1);
  const boneInSway = new Matrix4();
  const rearInSway = new Vector3();
  const sightLine = new Vector3();
  const aimTurn = new Quaternion();
  const aimPosition = new Vector3();
  const hipPosition = new Vector3();
  sway.updateMatrixWorld(true);
  placed = true;
  const measureAimPose = (): void => {
    // The bones were placed under the current sway transform, so remove it to get the pose in sway space.
    boneInSway.copy(sway.matrixWorld).invert().multiply(rifleBone.matrixWorld);
    rearInSway.copy(rearSight).applyMatrix4(boneInSway);
    sightLine.copy(frontSight).applyMatrix4(boneInSway).sub(rearInSway).normalize();
    aimTurn.setFromUnitVectors(sightLine, FORWARD);
    aimPosition.copy(rearInSway).applyQuaternion(aimTurn).negate().add(sightEye);
  };

  let kick = 0;
  let flashTimer = 0;
  let sprintBlend = 0;
  let aimBlend = 0;
  let bobAmount = 0;
  let bobPhase = 0;
  let wasSprinting = false;
  let reloading = 0;

  return {
    root,
    clipNames: clips.map((c) => c.name),
    get aimAmount(): number {
      return aimBlend;
    },
    update(deltaSeconds, motion): void {
      reloading = Math.max(0, reloading - deltaSeconds);
      if (motion.sprinting !== wasSprinting && reloading === 0) {
        play(motion.sprinting ? animations.sprintStart : animations.sprintEnd);
      }
      wasSprinting = motion.sprinting;
      mixer.update(deltaSeconds);
      align();

      const useProceduralSprint = animations.sprintStart === null;
      const blendRate = 1 - Math.exp(-deltaSeconds * 10);
      sprintBlend += ((motion.sprinting && useProceduralSprint ? 1 : 0) - sprintBlend) * blendRate;
      // The reload clip moves the rifle away from the eye, so the sights are only raised when not reloading.
      aimBlend += ((motion.aiming && reloading === 0 ? 1 : 0) - aimBlend) * (1 - Math.exp(-deltaSeconds * AIM_RATE));
      if (aimBlend < 1e-3) aimBlend = 0;
      const moving = motion.grounded && motion.speed > 0.5;
      bobAmount += ((moving ? 1 : 0) - bobAmount) * blendRate;
      bobPhase += deltaSeconds * motion.speed * 1.7;
      const bobScale = bobAmount * (1 + (motion.sprinting ? 1 : 0)) * rifleSize * (1 - AIM_STEADINESS * aimBlend);
      kick *= Math.exp(-deltaSeconds * 16);

      sprintEuler.set(SPRINT_ROTATION.x * sprintBlend + kick * 0.04, SPRINT_ROTATION.y * sprintBlend, SPRINT_ROTATION.z * sprintBlend);
      sprintTurn.setFromEuler(sprintEuler);
      // Turning around the pivot: shift = pivot - turn(pivot).
      pivotShift.copy(sprintPivot).applyQuaternion(sprintTurn).negate().add(sprintPivot);
      hipPosition.set(
        placement.offset[0] + pivotShift.x + SPRINT_POSITION.x * rifleSize * sprintBlend,
        placement.offset[1] + pivotShift.y + SPRINT_POSITION.y * rifleSize * sprintBlend,
        placement.offset[2] + pivotShift.z + SPRINT_POSITION.z * rifleSize * sprintBlend,
      );
      if (aimBlend > 0) {
        measureAimPose();
        hipPosition.lerp(aimPosition, aimBlend);
        sprintTurn.slerp(aimTurn, aimBlend);
      }
      sway.position.set(
        hipPosition.x + Math.sin(bobPhase) * 0.012 * bobScale,
        hipPosition.y - Math.abs(Math.sin(bobPhase)) * 0.018 * bobScale,
        hipPosition.z + kick * 0.06 * rifleSize * (1 - AIM_STEADINESS * aimBlend),
      );
      sway.quaternion.copy(sprintTurn);
      sway.updateMatrixWorld(true);

      flashTimer = Math.max(0, flashTimer - deltaSeconds);
      flash.visible = flashTimer > 0;
      flash.material.rotation = Math.random() * Math.PI;
      flashLight.intensity = flashTimer > 0 ? 3 : 0;
    },
    onShot(): void {
      kick = 1;
      flashTimer = FLASH_SECONDS;
      play(animations.shoot);
    },
    startReload(seconds): void {
      const clip = animations.reload === null ? undefined : clipNamed(animations.reload);
      reloading = seconds;
      play(animations.reload, clip === undefined || seconds <= 0 ? 1 : clip.duration / seconds);
    },
  };
}
