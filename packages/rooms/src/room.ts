import { ErrorCodes } from "@syncengine/contracts";
import type {
  ActorId,
  AppDefinition,
  Clock,
  LifecycleHook,
  LogStore,
  Outcome,
  Role,
  RoomId,
  SeededRng,
  SignedAction,
} from "@syncengine/contracts";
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
  readonly hooks?: readonly LifecycleHook[];
  readonly onHookError?: HookErrorSink;
  readonly mailboxCapacity?: number;
}

/** One room: its own mailbox, state, members and hook queues. */
export class Room<S, A> {
  private lifecycle: RoomState = "created";
  private readonly roles = new Map<ActorId, Role>();
  private readonly mailbox: Mailbox<SignedAction, Outcome>;
  private readonly hooks: HookDispatcher;
  private commit: RoomCommit<S, A> | undefined;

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
    const head = await store.head(this.id);
    let state = app.initialState({ rng: rngFor(this.id, 0), time: clock.now() });
    for await (const e of store.read(this.id, 1, head.seq)) {
      state = app.apply(state, e.signedAction.action as unknown as A, {
        actor: e.signedAction.action.actor,
        role: REPLAY_ROLE,
        seq: e.seq,
        time: e.time,
        rng: rngFor(this.id, e.seq),
      });
    }
    this.commit = new RoomCommit<S, A>({
      room: this.id,
      app,
      store,
      append: new AppendStep({ writer: this.o.writerFor(this.id), clock }),
      initial: state,
      rngFor: (seq) => rngFor(this.id, seq),
    });
    this.lifecycle = "active";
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
    if (outcome.ok) this.hooks.entry(this.id, outcome.entry);
    return outcome;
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
