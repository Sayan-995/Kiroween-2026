# creatures

Animals for game2 that are animated from code at runtime: no animation files, only a rigged model and poses.

## Eagle

Model: `assets/animals/Eagle` ("animated EAGLE" by Asim3d, CC-BY-4.0, see the root `CREDITS.md`). Its own clip is not used.

States: `stand`, `walk`, `takeoff`, `flap`, `glide`, `dive`, `land`. `stand` is the idle pose between the others.

```ts
import { EagleAnimator } from '@game2/creatures';

const animator = EagleAnimator.create(gltf.scene); // right after loading, before anything animates it
animator.request('walk');   // false when the current state cannot go there
animator.setWalkSpeed(0.7); // metres per second
animator.update(dt);        // every frame
animator.setState('land');  // forces a state that equest refuses (for example after a change of form)
```

Allowed moves: stand/walk to takeoff; takeoff ends in flap; flap, glide and dive switch among each other; flap, glide and dive can land; land ends in stand.

The clips carry only the body's own pose. The game moves and turns the actor along its flight path (pitch and bank of the whole bird). The actor origin is the ground under the perched bird, and the pelvis stays at the standing height in flight, so the origin follows the bird closely. Scale the model by `1 / EAGLE_RIG.unitsPerMetre` and shift it by `-rig.anchor` (see `src/viewer/main.ts`).

## How it works

- `src/rig`: `RigSpec` names bones by role (`wrist.R`, `thigh.L`). `CreatureRig` measures the rest pose and the creature's own frame (right, up, forward), and turns a `Pose` written in that frame into local bone transforms. Left and right are decided by where each bone sits.
- `src/clip`: bakes a pose function into a `THREE.AnimationClip` by sampling it. Looping clips close on themselves. Ground contact is solved per frame from the lowest toe.
- `src/eagle`: the eagle's rig spec, pose parts, poses, the six clips and the animator (state table, cross-fades).

A new animal needs a new rig spec and poses. The rig, clip and mixer code is shared.

## Viewer

```
pnpm --filter @game2/creatures dev    # http://localhost:5180
```

Buttons switch states, `tour (all states)` flies a route through all of them. URL options: `?clip=flap&u=0.5` freezes a frame (`t=` takes seconds), `cam=three|side|front|back|top`, `skeleton`, `tour`.

`node scripts/inspect-rig.mjs <file.gltf> [bone name filter]` prints the rest position of every joint.

In the game the eagle is a form of the player: `packages/client-web/src/view/character/eagle-body.ts` clones the loaded model per character, calls `makeEagleOpaque` (the exported material is alpha-blended, which makes the bird look see-through), and plays the snapshot's `motion` through `EagleAnimator`. `animator.perchedHeightMeters` and `animator.standHeightMeters` give the size of the standing bird and the height of its pelvis, so the body can be scaled to any height.
