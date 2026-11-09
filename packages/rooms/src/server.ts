import { createSha256, rngForEntry } from "@syncengine/canonical";
import { createConflictResolver } from "@syncengine/conflict";
import type {
  ActorId,
  AppDefinition,
  CheckpointStore,
  Clock,
  ConflictResolverPort,
  EphemeralHub,
  HashAlgorithm,
  Lease,
  LogHeader,
  LifecycleHook,
  LogicalTime,
  LogStore,
  Middleware,
  Module,
  Outcome,
  ReceiptStore,
  Role,
  RoomId,
  RoomLease,
  SeededRng,
  ServerBuilderHost,
  SignedAction,
  SnapshotStore,
  StateAtPort,
  VerifyStep,
} from "@syncengine/contracts";
import {
  ANY_ACTION,
  Dedupe,
  MiddlewareChain,
  PermissionCheck,
  RateLimit,
  ShapeValidation,
  type HookErrorSink,
  type Permissions,
  type RateLimitOptions,
} from "@syncengine/engine";
import { createEphemeralHub, type RateLimit as EphemeralRateLimit } from "@syncengine/ephemeral";
import { StateReconstructor, type CheckpointPolicy, type SnapshotPolicy } from "@syncengine/replay";
import { LogReader, LogWriter, createHeader, exportLogLines } from "@syncengine/log";
import { createMemoryLogStore } from "@syncengine/store";
import { verifyStoredLog, type VerifyOutcome } from "@syncengine/verify";
import { InProcessRoomLease } from "./lease.js";
import { RoomRegistry } from "./registry.js";
import { REPLAY_ROLE, RoomFactory, type Room } from "./room.js";

/** Thrown when another owner holds the room's lease. */
export class RoomLeaseError extends Error {
  constructor(readonly room: RoomId) {
    super(`room ${room} is owned by another node`);
    this.name = "RoomLeaseError";
  }
}

const DEFAULT_RATE_LIMIT: RateLimitOptions = { capacity: 100, refillTokens: 100, refillInterval: 1000 };
const DEFAULT_EPHEMERAL_LIMIT: EphemeralRateLimit = { capacity: 20, refillEvery: 100 };
const DEFAULT_PERMISSIONS: Permissions = { member: [ANY_ACTION] };

/** Collects dependencies and module contributions, then builds an independent server. */
export class ServerBuilder<S = unknown, A = unknown> implements ServerBuilderHost {
  private logStore: LogStore | undefined;
  private clockSource: Clock | undefined;
  private roomLease: RoomLease | undefined;
  private algorithm: HashAlgorithm | undefined;
  private rngSource: ((room: RoomId, seq: number) => SeededRng) | undefined;
  private rolePermissions: Permissions = DEFAULT_PERMISSIONS;
  private rateLimitOptions: RateLimitOptions = DEFAULT_RATE_LIMIT;
  private ephemeralLimit: EphemeralRateLimit = DEFAULT_EPHEMERAL_LIMIT;
  private errorSink: HookErrorSink | undefined;
  private resolver: ConflictResolverPort | undefined;
  private snapshotSource: SnapshotStore | undefined;
  private snapshotRule: SnapshotPolicy | undefined;
  private checkpointSource: CheckpointStore | undefined;
  private checkpointRule: CheckpointPolicy | undefined;
  private receiptSource: ReceiptStore | undefined;
  private readonly extraSteps: VerifyStep[] = [];
  private node = "local";
  private ttl: LogicalTime = 60_000;
  private idle: LogicalTime = 60_000;
  private cap: number | undefined;
  private readonly extraMiddleware: Middleware[] = [];
  private readonly extraHooks: LifecycleHook[] = [];

  constructor(private readonly app: AppDefinition<S, A>) {}

  store(store: LogStore): this { this.logStore = store; return this; }
  clock(clock: Clock): this { this.clockSource = clock; return this; }
  lease(lease: RoomLease): this { this.roomLease = lease; return this; }
  hashAlgorithm(alg: HashAlgorithm): this { this.algorithm = alg; return this; }
  rng(rngFor: (room: RoomId, seq: number) => SeededRng): this { this.rngSource = rngFor; return this; }
  permissions(permissions: Permissions): this { this.rolePermissions = permissions; return this; }
  rateLimit(options: RateLimitOptions): this { this.rateLimitOptions = options; return this; }
  /** Per-sender token bucket for ephemeral messages; independent of the action rate limit. */
  ephemeralRateLimit(limit: EphemeralRateLimit): this { this.ephemeralLimit = limit; return this; }
  onHookError(sink: HookErrorSink): this { this.errorSink = sink; return this; }
  /** Replaces the default conflict resolver (strict, rebase and custom policies). */
  conflictResolver(resolver: ConflictResolverPort): this { this.resolver = resolver; return this; }
  /** Where snapshots are loaded from when rooms open and saved to by the policy. */
  snapshotStore(store: SnapshotStore): this { this.snapshotSource = store; return this; }
  /** When snapshots are written; has no effect without a snapshot store. */
  snapshotPolicy(policy: SnapshotPolicy): this { this.snapshotRule = policy; return this; }
  /** Where checkpoints are written; verification reads them from here. */
  checkpointStore(store: CheckpointStore): this { this.checkpointSource = store; return this; }
  /** When checkpoints are written; has no effect without a checkpoint store. */
  checkpointPolicy(policy: CheckpointPolicy): this { this.checkpointRule = policy; return this; }
  /** Where anchor receipts are kept; the server holds it and exposes it as `Server.receipts`. */
  receiptStore(store: ReceiptStore): this { this.receiptSource = store; return this; }
  /** Adds a verify step that runs after the built-in steps, in registration order. */
  verifyStep(step: VerifyStep): this { this.extraSteps.push(step); return this; }
  nodeId(id: string): this { this.node = id; return this; }
  leaseTtl(ttl: LogicalTime): this { this.ttl = ttl; return this; }
  idleTimeout(timeout: LogicalTime): this { this.idle = timeout; return this; }
  maxRooms(max: number): this { this.cap = max; return this; }
  /** Adds middleware that runs after the built-in stages, in registration order. */
  use(middleware: Middleware): this { this.extraMiddleware.push(middleware); return this; }
  hook(hook: LifecycleHook): this { this.extraHooks.push(hook); return this; }
  module(module: Module): this { module.install(this); return this; }

  build(): Server<S, A> {
    if (!this.clockSource) throw new Error("createServer: a clock is required");
    const clock = this.clockSource;
    const store = this.logStore ?? createMemoryLogStore();
    const alg = this.algorithm ?? createSha256();
    const header = createHeader({ appId: this.app.id, appVersion: this.app.version, hashAlgorithm: alg });
    const lease = this.roomLease ?? new InProcessRoomLease(clock);
    const rngFor = this.rngSource ?? ((room, seq) => rngForEntry(alg, room, seq));
    const chain = new MiddlewareChain([
      new ShapeValidation(this.app.actions),
      new RateLimit(this.rateLimitOptions),
      new PermissionCheck(this.rolePermissions),
      new Dedupe({ log: store }),
      ...this.extraMiddleware,
    ]);
    const leases = new Map<RoomId, Lease>();
    const hooks: LifecycleHook[] = [...this.extraHooks];
    const factory = new RoomFactory<S, A>({
      app: this.app,
      store,
      clock,
      writerFor: (room) => new LogWriter({ store, room, header, hashAlgorithm: alg }),
      chain,
      permissions: this.rolePermissions,
      rngFor,
      conflictResolver: this.resolver ?? createConflictResolver(),
      hooks,
      hashAlgorithm: alg,
      ...(this.snapshotSource ? { snapshots: this.snapshotSource } : {}),
      ...(this.snapshotRule ? { snapshotPolicy: this.snapshotRule } : {}),
      ...(this.checkpointSource ? { checkpoints: this.checkpointSource } : {}),
      ...(this.checkpointRule ? { checkpointPolicy: this.checkpointRule } : {}),
      ...(this.errorSink ? { onHookError: this.errorSink } : {}),
    });
    const { node, ttl } = this;
    const opener = {
      async open(id: RoomId): Promise<Room<S, A>> {
        const held = await lease.acquire(id, node, ttl);
        if (!held) throw new RoomLeaseError(id);
        leases.set(id, held);
        try {
          return await factory.open(id);
        } catch (err) {
          leases.delete(id);
          await lease.release(held);
          throw err;
        }
      },
    };
    const registry = new RoomRegistry<S, A>({
      factory: opener,
      clock,
      idleTimeout: this.idle,
      ...(this.cap === undefined ? {} : { maxRooms: this.cap }),
    });
    // Release ownership when a room closes, unless it was already reopened.
    hooks.push({
      async onClose(room) {
        const held = leases.get(room);
        if (!held || registry.has(room)) return;
        leases.delete(room);
        await lease.release(held);
      },
    });
    // Answers state-at-sequence reads from the log, starting at the nearest snapshot when configured.
    const app = this.app;
    const snapshots = this.snapshotSource;
    const stateAt: StateAtPort = {
      at: (room, seq) =>
        new StateReconstructor<S, A>({
          app,
          store,
          rngFor: (n) => rngFor(room, n),
          roleOf: () => REPLAY_ROLE,
          ...(snapshots ? { snapshots } : {}),
        }).at(room, seq),
    };
    return new Server<S, A>(registry, lease, leases, node, ttl, stateAt, this.receiptSource, [...this.extraSteps], createEphemeralHub({ clock, rateLimit: this.ephemeralLimit }), {
      store,
      header,
      hashAlgorithm: alg,
      rngFor,
      verifyApp: app,
      ...(this.checkpointSource ? { checkpoints: this.checkpointSource } : {}),
    });
  }
}

/** What the server needs to export and verify a room from its own stores. */
interface ExportSource<S, A> {
  readonly store: LogStore;
  readonly header: LogHeader;
  readonly hashAlgorithm: HashAlgorithm;
  readonly rngFor: (room: RoomId, seq: number) => SeededRng;
  readonly verifyApp: AppDefinition<S, A>;
  readonly checkpoints?: CheckpointStore;
}

/** A running composition: rooms are opened on demand and owned through the lease. */
export class Server<S, A> {
  constructor(
    private readonly registry: RoomRegistry<S, A>,
    private readonly lease: RoomLease,
    private readonly leases: Map<RoomId, Lease>,
    private readonly node: string,
    private readonly ttl: LogicalTime,
    /** Read-only state-at-sequence port; hand it to the transport session as stateAt. */
    readonly stateAt: StateAtPort,
    /** Receipt store set on the builder, if any. */
    readonly receipts: ReceiptStore | undefined,
    /** Module-contributed verify steps, in registration order. */
    readonly verifySteps: readonly VerifyStep[],
    /** Per-room ephemeral channels; hand it to the transport session as ephemeral. Never touches the log. */
    readonly ephemeral: EphemeralHub,
    private readonly source: ExportSource<S, A>,
  ) {}

  /** Streams the room as canonical export lines: header, entries, checkpoints, then receipts. */
  async *exportRoom(id: RoomId): AsyncGenerator<string, void, undefined> {
    const { store, header, checkpoints } = this.source;
    yield* exportLogLines({
      reader: new LogReader({ store, room: id }),
      header,
      ...(checkpoints ? { checkpoints: checkpoints.list(id) } : {}),
      ...(this.receipts ? { receipts: await this.receipts.list(id) } : {}),
    });
  }

  /** Verifies the room's stored log with the built-in steps, then the registered module steps. */
  verifyRoom(id: RoomId): Promise<VerifyOutcome> {
    const { store, header, checkpoints, hashAlgorithm, rngFor, verifyApp } = this.source;
    return verifyStoredLog(
      { store, room: id, header, ...(checkpoints ? { checkpoints: () => checkpoints.list(id) } : {}) },
      {
        app: verifyApp,
        hashAlgorithm,
        rngFor: (seq) => rngFor(id, seq),
        roleOf: () => REPLAY_ROLE,
        steps: this.verifySteps,
      },
    );
  }

  get openRooms(): number {
    return this.registry.size;
  }

  /** Opens (or returns) the room after confirming this node still owns it. */
  async room(id: RoomId): Promise<Room<S, A>> {
    const room = await this.registry.get(id);
    const held = this.leases.get(id);
    const renewed = held ? await this.lease.renew(held, this.ttl) : undefined;
    if (!renewed) throw new RoomLeaseError(id);
    this.leases.set(id, renewed);
    return room;
  }

  async join(id: RoomId, actor: ActorId, role: Role = "member"): Promise<Room<S, A>> {
    const room = await this.room(id);
    room.setRole(actor, role);
    return room;
  }

  async submit(id: RoomId, signed: SignedAction): Promise<Outcome> {
    return (await this.room(id)).submit(signed);
  }

  evictIdle(): Promise<RoomId[]> {
    return this.registry.evictIdle();
  }

  close(): Promise<void> {
    return this.registry.closeAll();
  }
}

/** Starts a builder. Only the clock is mandatory; everything else has an in-process default. */
export function createServer<S, A>(app: AppDefinition<S, A>): ServerBuilder<S, A> {
  return new ServerBuilder<S, A>(app);
}
