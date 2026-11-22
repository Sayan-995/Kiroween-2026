import { SOLDIER_FORM } from '@game2/contracts';
import type { ActorSnapshot, CharacterObstacle } from '@game2/contracts';
import type { FormRegistry } from '@game2/sim';

/**
 * The bodies that characters cannot walk through: every living character, with the movement capsule of the form it
 * has now, scaled to its height (the NPC and a remote soldier may be a little taller or shorter than the local one).
 * `blocks` leaves out the ones that should not count, for example a remote player whose position is not known yet.
 */
export function characterObstacles(snapshots: readonly ActorSnapshot[], forms: FormRegistry, blocks: (snapshot: ActorSnapshot) => boolean): CharacterObstacle[] {
  const obstacles: CharacterObstacle[] = [];
  for (const snapshot of snapshots) {
    if (!snapshot.alive || !blocks(snapshot)) continue;
    const spec = forms.spec(forms.has(snapshot.form) ? snapshot.form : SOLDIER_FORM);
    const k = spec.heightMeters > 0 && snapshot.height > 0 ? snapshot.height / spec.heightMeters : 1;
    obstacles.push({ owner: snapshot.id, feet: snapshot.position, radius: spec.ground.capsuleRadius * k, height: spec.ground.capsuleHeight * k });
  }
  return obstacles;
}
