import type { ActorEvent, ActorFeed, ActorId, ActorSnapshot, FormId } from '@game2/contracts';
import { Group } from 'three';
import type { Object3D, Vector3 } from 'three';
import type { BodyFactory, GroundHeight } from '../view/character/actor-body.js';
import { createActorView } from '../view/character/actor-view.js';
import type { ActorView } from '../view/character/actor-view.js';

export interface ActorRegistry {
  /** Add this to the scene. */
  readonly root: Object3D;
  /** Starts drawing and stepping a character. Any ActorFeed works: an NPC now, a remote player later. */
  add(feed: ActorFeed): void;
  remove(id: ActorId): void;
  feed(id: ActorId): ActorFeed | undefined;
  /** Advances every feed by one fixed step and returns the events they produced, in order. */
  step(): readonly ActorEvent[];
  /** The newest snapshot of every actor. Valid until the next `step()`. */
  snapshots(): readonly ActorSnapshot[];
  /** Whether the actor's body is drawn now (false for a remote player with no poses yet, or a first-person local player). */
  shown(id: ActorId): boolean;
  /** Poses every view between its last two snapshots. */
  update(alpha: number, deltaSeconds: number): void;
  /** World position of an actor's barrel tip, when the actor is known and its body in view has a weapon. */
  muzzleWorld(id: ActorId, out: Vector3): Vector3 | undefined;
  /** An actor's bite has just reached someone: its body plays the hit-stop. */
  onBiteHit(id: ActorId): void;
  /** The body map has grown: every character builds the new bodies now. */
  bodiesChanged(): void;
  dispose(): void;
}

/** A feed that can say where its body is at the drawn frame (a remote player); the NPC cannot. */
type FramePoseSource = () => { readonly position: ActorSnapshot['position']; readonly yaw: number; readonly pitch: number } | undefined;

function framePoseOf(feed: ActorFeed): FramePoseSource | undefined {
  const source = (feed as { framePose?: FramePoseSource }).framePose;
  return source === undefined ? undefined : source.bind(feed);
}

/** Feeds that hold subscriptions or buffers (a remote player) have a `dispose`; the NPC has none. */
function releaseFeed(feed: ActorFeed): void {
  (feed as { dispose?: () => void }).dispose?.();
}

interface Entry {
  readonly feed: ActorFeed;
  readonly view: ActorView;
  previous: ActorSnapshot;
  current: ActorSnapshot;
  /** Events from the step done when the feed was added. */
  queued: readonly ActorEvent[];
}

/**
 * Keeps one view per character and steps all feeds with the game's fixed step.
 * The registry never looks inside a feed, so adding a remote player means adding another feed, nothing else.
 */
export interface ActorRegistryOptions {
  /** Whether the health bar floats over characters. Default true. */
  readonly showHealthBar?: boolean;
  /** Length of the burst that hides a change of form. */
  readonly effectSeconds?: number;
  /** Id of the local player. Its body has no health bar. */
  readonly localId?: ActorId;
  /** The ground under a point, for bodies that lie along it (the snake). */
  readonly groundHeight?: GroundHeight;
  /** Heading the local player's camera looks along. Its animal turns its head toward it. */
  readonly lookYaw?: () => number;
}

export function createActorRegistry(bodies: ReadonlyMap<FormId, BodyFactory>, options: ActorRegistryOptions = {}): ActorRegistry {
  const showHealthBar = options.showHealthBar ?? true;
  const root = new Group();
  root.name = 'actors';
  const entries = new Map<ActorId, Entry>();
  let latest: readonly ActorSnapshot[] = [];

  const refresh = (): void => {
    latest = Array.from(entries.values(), (entry) => entry.current);
  };

  return {
    root,
    add(feed): void {
      if (entries.has(feed.id)) throw new Error(`Actor ${feed.id} is already registered`);
      const first = feed.step();
      const view = createActorView(feed.id, bodies, {
        showHealthBar: feed.id === options.localId ? false : showHealthBar,
        ...(options.effectSeconds === undefined ? {} : { effectSeconds: options.effectSeconds }),
        ...(feed.label === undefined ? {} : { label: () => feed.label?.() ?? '' }),
        ...(options.groundHeight === undefined ? {} : { groundHeight: options.groundHeight }),
        ...(options.lookYaw === undefined || feed.id !== options.localId ? {} : { lookYaw: options.lookYaw }),
      });
      view.root.visible = first.hidden !== true;
      root.add(view.root);
      entries.set(feed.id, { feed, view, previous: first.snapshot, current: first.snapshot, queued: first.events });
      refresh();
    },
    remove(id): void {
      const entry = entries.get(id);
      if (entry === undefined) return;
      entry.view.dispose();
      releaseFeed(entry.feed);
      entries.delete(id);
      refresh();
    },
    feed(id): ActorFeed | undefined {
      return entries.get(id)?.feed;
    },
    step(): readonly ActorEvent[] {
      const events: ActorEvent[] = [];
      for (const entry of entries.values()) {
        const update = entry.feed.step();
        entry.previous = entry.current;
        entry.current = update.snapshot;
        entry.view.root.visible = update.hidden !== true;
        const all = entry.queued.length > 0 ? [...entry.queued, ...update.events] : update.events;
        entry.queued = [];
        for (const event of all) {
          if (event.kind === 'shot') entry.view.onShot();
          events.push(event);
        }
      }
      refresh();
      return events;
    },
    snapshots(): readonly ActorSnapshot[] {
      return latest;
    },
    shown(id): boolean {
      return entries.get(id)?.view.root.visible === true;
    },
    update(alpha, deltaSeconds): void {
      for (const entry of entries.values()) {
        // A remote player is sampled at the frame's own time, so its body moves every frame instead of every step.
        const pose = entry.view.root.visible ? framePoseOf(entry.feed)?.() : undefined;
        if (pose === undefined) {
          entry.view.update(entry.previous, entry.current, alpha, deltaSeconds);
          continue;
        }
        // The previous snapshot stays as it is, so the body still sees changes between steps (death, firing, form).
        // With alpha 1 the view draws the current one, here placed at the frame's pose.
        const drawn: ActorSnapshot = { ...entry.current, position: pose.position, yaw: pose.yaw, pitch: pose.pitch };
        entry.view.update(entry.previous, drawn, 1, deltaSeconds);
      }
    },
    muzzleWorld(id, out): Vector3 | undefined {
      return entries.get(id)?.view.muzzleWorld(out);
    },
    onBiteHit(id): void {
      entries.get(id)?.view.onBiteHit();
    },
    bodiesChanged(): void {
      for (const entry of entries.values()) entry.view.prepare();
    },
    dispose(): void {
      for (const entry of entries.values()) {
        entry.view.dispose();
        releaseFeed(entry.feed);
      }
      entries.clear();
      latest = [];
      root.removeFromParent();
    },
  };
}
