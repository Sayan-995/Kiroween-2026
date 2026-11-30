import type { ActorEvent, ActorFeed, ActorId, ActorSnapshot, ActorUpdate, FormId, HitResult } from '@game2/contracts';
import type { FormedPlayerSim, FormRegistry } from '@game2/sim';

export interface LocalPlayerFeedDeps {
  readonly id: ActorId;
  readonly sim: FormedPlayerSim;
  readonly registry: FormRegistry;
}

/** Everything about the local player that other feeds read from the room: it takes no damage in offline mode. */
export const LOCAL_HEALTH = 100;

/**
 * Turns the local simulation into snapshots, so that the player is drawn like any other character.
 * In a first-person form it asks not to be drawn (the camera sits in its head); in a chase form it is drawn.
 */
export function createLocalPlayerFeed(deps: LocalPlayerFeedDeps): ActorFeed {
  const { id, sim, registry } = deps;
  let previousForm: FormId = sim.form;

  return {
    id,
    step(): ActorUpdate {
      const form = sim.form;
      const spec = registry.spec(form);
      const state = sim.state;
      const facing = sim.facing;
      const events: ActorEvent[] = [];
      if (form !== previousForm) events.push({ kind: 'transformed', actor: id, from: previousForm, to: form });
      previousForm = form;
      const snapshot: ActorSnapshot = {
        id,
        tick: state.tick,
        position: state.position,
        velocity: state.velocity,
        height: spec.heightMeters,
        yaw: facing.yaw,
        pitch: facing.pitch,
        grounded: state.grounded,
        health: LOCAL_HEALTH,
        maxHealth: LOCAL_HEALTH,
        alive: true,
        firing: false,
        reloading: false,
        respawns: state.respawns,
        form,
        motion: sim.motion,
      };
      return { snapshot, events, hidden: spec.view === 'first-person' };
    },
    reportHit(): HitResult {
      return { accepted: false };
    },
  };
}
