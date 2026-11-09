import { hashCanonicalHex, type CanonicalValue } from "@syncengine/canonical";
import { ErrorCodes } from "@syncengine/contracts";
import type {
  ActorId,
  AppDefinition,
  ChangeLookup,
  ChangeRecord,
  Checkpoint,
  CheckpointStore,
  Clock,
  ConflictResolverPort,
  HashAlgorithm,
  LifecycleHook,
  LogStore,
  Outcome,
  PathChangeRecord,
  Role,
  RoomId,
  SeededRng,
  SignedAction,
  SnapshotStore,
} from "@syncengine/contracts";
import { rebuildBlameIndex, type BlameIndex } from "@syncengine/blame";
import { StateReconstructor, type CheckpointPolicy, type SnapshotPolicy } from "@syncengine/replay";
import {
  AppendStep,
  HookDispatcher,
  Mailbox,
  RoomCommit,
  isAllowed,
  type EntryWriter,
  type HookErrorSink,
  type MiddlewareChain,
  type Permissions,
} from "@syncengine/engine";

export type RoomState = "created" | "active" | "idle" | "closed";

/** Role given to the context of entries replayed on open; roles are not stored in the log. */
export const REPLAY_ROLE: Role = "replay";

const rejection = (code: typeof ErrorCodes.FORBIDDEN, message: string): Outcome => ({
  ok: false,
  code,
  message,
});

export interface RoomFactoryOptions<S, A> {
  readonly app: AppDefinition<S, A>;
  readonly store: LogStore;
  readonly clock: Clock;
  /** Returns the writer for one room's log. Called once per room. */
  readonly writerFor: (room: RoomId) => EntryWriter;
  /** Immutable chain shared by every room built by this factory. */
  readonly chain: MiddlewareChain;
  readonly permissions: Permissions;
  readonly rngFor: (room: RoomId, seq: number) => SeededRng;
  /** Judges each action against newer entries; the room itself answers change lookups. */
  readonly conflictResolver?: ConflictResolverPort;
  /** Where snapshots are read on open and written by the policy. Without it rooms replay from genesis. */
  readonly snapshots?: SnapshotStore;
  /** Decides when to write a snapshot; requires `snapshots` and `hashAlgorithm`. Defaults to never. */
  readonly snapshotPolicy?: SnapshotPolicy;
  /** Where checkpoints are written and the newest one is read on open. */
  readonly checkpoints?: CheckpointStore;
  /** Decides when to write a checkpoint; requires `checkpoints` and `hashAlgorithm`. Defaults to never. */
  readonly checkpointPolicy?: CheckpointPolicy;
  /** Hash used for snapshot and checkpoint state hashes. */
  readonly hashAlgorithm?: HashAlgorithm;
  readonly hooks?: readonly LifecycleHook[];
  readonly onHookError?: HookErrorSink;
  readonly mailboxCapacity?: number;
}

/** One room: its own mailbox, state, members and hook queues. */
export class Room<S, A> implements ChangeLookup {
  private lifecycle: RoomState = "created";
  private readonly roles = new Map<ActorId, Role>();
  private readonly mailbox: Mailbox<SignedAction, Outcome>;
  private readonly hooks: HookDispatcher;
  private commit: RoomCommit<S, A> | undefined;
  private blame: BlameIndex | undefined;
  private headSeq = 0;
  private lastSnapshotSeq = 0;
  private headHash: string | undefined;
  private lastCheckpoint: Checkpoint | undefined;

  constructor(
    readonly id: RoomId,
    private readonly o: RoomFactoryOptions<S, A>,
  ) {
    this.hooks = new HookDispatcher(o.hooks ?? [], o.onHookError ?? (() => undefined));
    this.mailbox = new Mailbox<SignedAction, Outcome>((s) => this.process(s), {
      ...(o.mailboxCapacity === undefined ? {} : { capacity: o.mailboxCapacity }),
    });
  }

  get status(): RoomState {
    return this.lifecycle;
  }

  /** Current state; throws until the room is opened. */
  get state(): S {
    if (!this.commit) throw new Error(`room ${this.id} is not open`);
    return this.commit.state;
  }

  /** Rebuilds state by replaying the room's log, then makes the room active. */
  async open(): Promise<void> {
    if (this.lifecycle !== "created") throw new Error(`room ${this.id} is ${this.lifecycle}`);
    const { app, store, clock, rngFor } = this.o;
    const rebuilt = await new StateReconstructor<S, A>({
      app,
      store,
      rngFor: (seq) => rngFor(this.id, seq),
      roleOf: () => REPLAY_ROLE,
      ...(this.o.snapshots ? { snapshots: this.o.snapshots } : {}),
    }).latest(this.id);
    const state = rebuilt.state;
    this.headSeq = rebuilt.seq;
    this.lastSnapshotSeq = (await this.o.snapshots?.nearest(this.id, rebuilt.seq))?.seq ?? 0;
    this.headHash = (await store.head(this.id)).hash;
    this.lastCheckpoint = await this.o.checkpoints?.latest(this.id);
    const blame = await rebuildBlameIndex<S, A>({
      app,
      store,
      room: this.id,
      rngFor: (seq) => rngFor(this.id, seq),
      roleOf: () => REPLAY_ROLE,
    });
    this.blame = blame;
    this.commit = new RoomCommit<S, A>({
      room: this.id,
      app,
      store,
      append: new AppendStep({ writer: this.o.writerFor(this.id), clock }),
      initial: state,
      rngFor: (seq) => rngFor(this.id, seq),
      onCommitted: (entry, before, after) => blame.onApplied(entry, before, after),
      ...(this.o.conflictResolver ? { conflict: { resolver: this.o.conflictResolver, changes: this } } : {}),
    });
    this.lifecycle = "active";
  }

  /** Most recent change to `path` at or before `at` (default: latest). */
  lastChange(path: string, at?: number): ChangeRecord | undefined {
    return this.index().lastChange(path, at);
  }

  /** Ordered changes to `path` up to and including `at` (default: latest). */
  history(path: string, at?: number): ChangeRecord[] {
    return this.index().history(path, at);
  }

  /** Of `paths`, those changed by entries after `since`, each with its latest change. */
  changedSince(paths: Iterable<string>, since: number, at?: number): PathChangeRecord[] {
    return this.index().changedSince(paths, since, at);
  }

  private index(): BlameIndex {
    if (!this.blame) throw new Error(`room ${this.id} is not open`);
    return this.blame;
  }

  setRole(actor: ActorId, role: Role): void {
    this.roles.set(actor, role);
  }

  removeMember(actor: ActorId): boolean {
    return this.roles.delete(actor);
  }

  roleOf(actor: ActorId): Role | undefined {
    return this.roles.get(actor);
  }

  members(): ReadonlyMap<ActorId, Role> {
    return new Map(this.roles);
  }

  /** Permission check for middleware and callers; unknown actors are denied. */
  can(actor: ActorId, actionType: string): boolean {
    const role = this.roles.get(actor);
    return role !== undefined && isAllowed(this.o.permissions, role, actionType);
  }

  /** Queues the action behind earlier ones; resolves with its outcome. */
  submit(signed: SignedAction): Promise<Outcome> {
    if (this.lifecycle === "created" || this.lifecycle === "closed") {
      return Promise.reject(new Error(`room ${this.id} is ${this.lifecycle}`));
    }
    return this.mailbox.enqueue(signed);
  }

  /** Marks an active room idle once its queue is empty. Returns whether it did. */
  async markIdle(): Promise<boolean> {
    if (this.lifecycle !== "active") return false;
    await this.mailbox.idle();
    if (this.lifecycle !== "active" || this.mailbox.pending > 0) return false;
    this.lifecycle = "idle";
    return true;
  }

  /** Drains queued work, fires the close hook and stops accepting actions. */
  async close(): Promise<void> {
    if (this.lifecycle === "closed") return;
    this.lifecycle = "closed";
    this.mailbox.close();
    await this.mailbox.idle();
    await this.snapshotIf("onClose");
    await this.checkpointIf("onClose");
    this.hooks.close(this.id);
    await this.hooks.idle();
  }

  private async process(signed: SignedAction): Promise<Outcome> {
    if (this.lifecycle === "idle") this.lifecycle = "active";
    const role = this.roles.get(signed.action.actor);
    if (role === undefined) {
      return rejection(ErrorCodes.FORBIDDEN, `${signed.action.actor} is not a member`);
    }
    const outcome = await this.o.chain.run(
      signed,
      { room: this.id, actor: signed.action.actor, role, time: this.o.clock.now() },
      (this.commit as RoomCommit<S, A>).run,
    );
    if (outcome.ok) {
      this.headSeq = outcome.entry.seq;
      this.headHash = outcome.entry.hash;
      this.hooks.entry(this.id, outcome.entry);
      await this.snapshotIf("afterEntry");
      await this.checkpointIf("afterEntry");
    }
    return outcome;
  }

  /** Saves a snapshot when the policy asks. A failed save is retried at the next trigger. */
  private async snapshotIf(event: "afterEntry" | "onClose"): Promise<void> {
    const { snapshots, snapshotPolicy, hashAlgorithm, clock } = this.o;
    if (!snapshots || !snapshotPolicy || !hashAlgorithm || !this.commit) return;
    const seq = this.headSeq;
    if (seq === 0 || !snapshotPolicy[event]({ seq, lastSnapshotSeq: this.lastSnapshotSeq })) return;
    const state = this.commit.state;
    try {
      await snapshots.put(this.id, {
        seq,
        state,
        stateHash: hashCanonicalHex(hashAlgorithm, state as CanonicalValue),
        time: clock.now(),
      });
      this.lastSnapshotSeq = seq;
    } catch {
      // Snapshots are derived data; the accepted entry stands regardless.
    }
  }

  /** Writes a checkpoint of the head entry and state when the policy asks. A failed write is retried at the next trigger. */
  private async checkpointIf(event: "afterEntry" | "onClose"): Promise<void> {
    const { checkpoints, checkpointPolicy, hashAlgorithm, clock } = this.o;
    if (!checkpoints || !checkpointPolicy || !hashAlgorithm || !this.commit || this.headHash === undefined) return;
    const seq = this.headSeq;
    if (seq === 0 || !checkpointPolicy[event]({ seq, lastCheckpoint: this.lastCheckpoint })) return;
    const checkpoint: Checkpoint = {
      seq,
      stateHash: hashCanonicalHex(hashAlgorithm, this.commit.state as CanonicalValue),
      entryHash: this.headHash,
      time: clock.now(),
    };
    try {
      await checkpoints.put(this.id, checkpoint);
      this.lastCheckpoint = checkpoint;
      this.hooks.checkpoint(this.id, checkpoint);
    } catch {
      // Checkpoints are derived data; the accepted entry stands regardless.
    }
  }
}

/** Creates rooms bound to one application definition and one log. */
export class RoomFactory<S, A> {
  constructor(private readonly options: RoomFactoryOptions<S, A>) {}

  /** Returns a room in the `created` state; call `open` to replay its log. */
  create(id: RoomId): Room<S, A> {
    return new Room<S, A>(id, this.options);
  }

  async open(id: RoomId): Promise<Room<S, A>> {
    const room = this.create(id);
    await room.open();
    return room;
  }
}
