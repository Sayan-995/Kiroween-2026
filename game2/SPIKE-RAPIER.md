# Spike: Rapier character controller on the real terrain

Task 2 of `shooter-roam-terrain`. Script: `spike/rapier-terrain.ts` (run with `pnpm spike [plain|fix-internal-edges|fix-internal-edges-two-sided]` after `pnpm build` and `pnpm assets:prepare`).

## Result

Rapier works on this terrain. Libraries: `@dimforge/rapier3d-deterministic-compat` 0.21.0, Node 24.

| Check | Result |
|---|---|
| Collider build for 86,875 triangles in Node | about 240 to 360 ms, process RSS about 125 MB |
| Standing still for 12 s | grounded all the time, no creep (y at 2 s equals y at 12 s, jitter 0.1 mm) |
| Flat-ground jump apex | 1.250 m (target 1.25 m) after the velocity-average integration below |
| 25,500 random-walk steps (24 walks, random keys, headings and jumps) | 0 penetrations, 0 crossings, 0 respawns |
| Walking and jumping at the Haven buildings from 4 sides | 0 penetrations, 0 crossings |
| Walking and jumping at 4 steep surfaces (normal Y 0.18 to 0.27, about 75 to 80 degrees) | 0 penetrations, 0 crossings, grounded climb of at most 1.1 m without jumping |
| Same input sequence in two separate Node processes | identical state fingerprint |
| `plain`, `fix-internal-edges`, `fix-internal-edges-two-sided` trimesh modes | identical results on these scenarios |

## Decisions

- **Trimesh mode default:** `fix-internal-edges-two-sided`. The flags are available in the pinned version. The plain mode behaved the same on the test scenarios, but the fix avoids ghost collisions on triangle seams, and the two-sided variant is the safe one for an open (not closed) mesh.
- **Kinematic body update:** `setTranslation` on a kinematic body does not move its collider. The adapter uses `setNextKinematicTranslation` followed by `world.step()` for every move. A step is cheap here (static mesh, one moving collider).
- **Vertical integration:** the step moves by the average of the start and end vertical velocity, which makes the jump apex exact. The simple form (use the end velocity) gave 1.189 m, 4.9 percent low.
- **Movement defaults:** the defaults in the requirements table worked unchanged (`maxSlopeClimbAngleDeg` 50, `minSlopeSlideAngleDeg` 55, `maxStepHeight` 0.35, `minStepWidth` 0.2, `snapToGroundDistance` 0.3).
- **Spawn point:** (x 40, z -40), ground height 8.10 m. It was chosen from a 10 m grid: the ground is flat (normal Y at least 0.98, height within 0.15 m at 4 m in every direction) and nothing is within 6 m horizontally. It is the nearest such point to the origin. It is in `config/spawn.json`.
- **Node groups `Plane_7`, `Rock_9`, `Tree1_171`, `Tree2_173`, `Trunk_174`:** left out of the collision set, as planned. Confirm visually in task 10.

## Notes

- The Haven node group is a cluster of structures, not one solid box. The footprint box (X 14 to 41, Z 18 to 38) contains open ground, so "entering the footprint" is not a failure. The invariants that matter are no penetration and no crossing of any triangle, and those hold.
- Jumping while pushing into a steep surface can gain height (5.9 m in one case near (16, 35)). The character reaches ledges and stairs by chaining jumps, and every step respects collision. This is expected behaviour for a jump of 1.25 m. No fix is needed unless the project owner wants climbing limited.
- Maximum horizontal speed in random walks was 6.8 m/s. Sliding down steep slopes adds speed beyond `moveSpeed`, which Requirement 6.8 allows.
