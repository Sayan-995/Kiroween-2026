import {
  AmbientLight,
  AxesHelper,
  Color,
  DirectionalLight,
  GridHelper,
  Group,
  type Mesh,
  PerspectiveCamera,
  Scene,
  SkeletonHelper,
  Timer,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EagleAnimator, type EagleState } from '../eagle/eagle-animator';
import { EAGLE_CLIP_NAMES, EAGLE_CLIP_SECONDS } from '../eagle/eagle-clips';
import { makeEagleOpaque } from '../eagle/eagle-material';
import { EAGLE_RIG } from '../eagle/eagle-rig';
import { TOUR, type TourStage } from './tour';

const canvas = document.getElementById('view') as HTMLCanvasElement;
const panel = document.getElementById('panel') as HTMLElement;
const status = document.getElementById('status') as HTMLElement;
const params = new URLSearchParams(window.location.search);

const renderer = new WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);

const scene = new Scene();
scene.background = new Color(0x2b3a4a);
scene.add(new AmbientLight(0xffffff, 1.6));
const sun = new DirectionalLight(0xffffff, 2.2);
sun.position.set(3, 6, 4);
scene.add(sun);
scene.add(new GridHelper(40, 40, 0x88aacc, 0x44556a));
scene.add(new AxesHelper(0.5));

const camera = new PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.05, 200);
const controls = new OrbitControls(camera, canvas);
const focus = new Vector3(0, 0.45, 0);
const views: Readonly<Record<string, readonly [number, number, number]>> = {
  three: [1.6, 1.0, 1.9],
  side: [2.6, 0.6, 0],
  front: [0, 0.7, 2.8],
  back: [0, 0.8, -2.8],
  top: [0.01, 3.2, 0],
};
const [cx, cy, cz] = views[params.get('cam') ?? 'three'] ?? views['three'] ?? [1.6, 1, 1.9];
controls.target.copy(focus);
const zoom = Number(params.get('zoom') ?? 1);
camera.position.set(focus.x + (cx - focus.x) / zoom, focus.y + (cy - focus.y) / zoom, focus.z + (cz - focus.z) / zoom);
controls.update();

const actor = new Group();
scene.add(actor);

function buttons(animator: EagleAnimator, tourStart: () => void): void {
  for (const name of EAGLE_CLIP_NAMES) {
    const button = document.createElement('button');
    button.textContent = name;
    button.addEventListener('click', () => {
      stopTour();
      if (!animator.request(name)) animator.scrub(name, 0);
    });
    panel.append(button);
  }
  const tour = document.createElement('button');
  tour.textContent = 'tour (all states)';
  tour.addEventListener('click', tourStart);
  panel.append(tour);
}

interface TourRun {
  index: number;
  elapsed: number;
  from: Vector3;
  heading: number;
}
/** The running tour, if any. Held in an object so the module has no reassigned top-level variable. */
const tour: { run: TourRun | undefined } = { run: undefined };
function stopTour(): void {
  tour.run = undefined;
}

new GLTFLoader().load('/Eagle/scene.gltf', (gltf) => {
  const model = gltf.scene;
  const animator = EagleAnimator.create(model);
  const s = 1 / EAGLE_RIG.unitsPerMetre;
  model.scale.setScalar(s);
  model.position.set(-animator.rig.anchor.x * s, 0, -animator.rig.anchor.z * s);
  actor.add(model);
  makeEagleOpaque(model);
  model.traverse((o) => {
    if ((o as Mesh).isMesh) o.frustumCulled = false;
  });
  if (params.has('skeleton')) scene.add(new SkeletonHelper(model));

  const startTour = (): void => {
    animator.scrub('stand', 0);
    animator.request('stand');
    actor.position.set(0, 0, 0);
    actor.rotation.set(0, 0, 0);
    tour.run = { index: -1, elapsed: 0, from: new Vector3(), heading: 0 };
  };
  buttons(animator, startTour);

  const clipName = params.get('clip') as EagleState | null;
  const frozen = clipName !== null && (EAGLE_CLIP_NAMES as readonly string[]).includes(clipName);
  if (frozen && clipName) {
    const seconds = params.has('u') ? Number(params.get('u')) * EAGLE_CLIP_SECONDS[clipName] : Number(params.get('t') ?? 0);
    animator.scrub(clipName, seconds);
  } else if (params.has('tour')) {
    startTour();
  }

  const timer = new Timer();
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    const dt = Math.min(timer.getDelta(), 0.1);
    if (!frozen) animator.update(dt);
    if (tour.run) advanceTour(animator, dt, tour.run);
    controls.target.lerp(new Vector3(actor.position.x, actor.position.y + 0.45, actor.position.z), 0.1);
    controls.update();
    renderer.render(scene, camera);
    const mark = [...panel.querySelectorAll('button')];
    for (const b of mark) b.classList.toggle('on', b.textContent === animator.state);
    status.textContent = `state ${animator.state}\nposition ${actor.position.x.toFixed(1)} ${actor.position.y.toFixed(1)} ${actor.position.z.toFixed(1)}`;
  });
});

/** Moves the eagle along a scripted route so that every state shows with the motion the game will give it. */
function advanceTour(animator: EagleAnimator, dt: number, state: TourRun): void {
  const stage: TourStage | undefined = TOUR[state.index];
  if (!stage || state.elapsed >= stage.seconds) {
    state.index += 1;
    state.elapsed = 0;
    const next = TOUR[state.index];
    if (!next) {
      stopTour();
      return;
    }
    state.from.copy(actor.position);
    animator.request(next.state);
    if (next.state === 'walk') animator.setWalkSpeed(next.speed);
    return;
  }
  state.elapsed += dt;
  const k = Math.min(1, state.elapsed / stage.seconds);
  actor.position.x += Math.sin(state.heading) * stage.speed * dt;
  actor.position.z += Math.cos(state.heading) * stage.speed * dt;
  const eased = k * k * (3 - 2 * k);
  actor.position.y = state.from.y + (stage.toHeight - state.from.y) * eased;
  actor.rotation.set(-(stage.pitchDegrees * Math.PI) / 180, state.heading, 0, 'YXZ');
}
