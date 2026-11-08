import { canonicalize, createSha256 } from "@syncengine/canonical";
import type {
  ActorId,
  AppDefinition,
  Clock,
  HashAlgorithm,
  Lease,
  LifecycleHook,
  LogicalTime,
  LogStore,
  Middleware,
  Outcome,
  Role,
  RoomId,
  RoomLease,
  SeededRng,
  SignedAction,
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
import { LogWriter, createHeader } from "@syncengine/log";
import { createMemoryLogStore } from "@syncengine/store";
import { InProcessRoomLease } from "./lease.js";
import { RoomRegistry } from "./registry.js";
import { RoomFactory, type Room } from "./room.js";

/** Installable extension. It only talks to the builder it is handed. */
export interface Module {
  readonly name: string;
  install(builder: ServerBuilder): void;
}

/** Thrown when another owner holds the room's lease. */
export class RoomLeaseError extends Error {
  constructor(readonly room: RoomId) {
    super(`room ${room} is owned by another node`);
    this.name = "RoomLeaseError";
  }
}

const DEFAULT_RATE_LIMIT: RateLimitOptions = { capacity: 100, refillTokens: 100, refillInterval: 1000 };
const DEFAULT_PERMISSIONS: Permissions = { member: [ANY_ACTION] };

/** Deterministic randomness derived from the room, the entry seq and the hash algorithm. */
function hashedRng(alg: HashAlgorithm, room: RoomId, seq: number): SeededRng {
  let counter = 0;
  return {
    nextInt(maxExclusive) {
      const d = alg.digest(canonicalize({ room, seq, counter: counter++ }));
      let n = 0;
      for (let i = 0; i < 6; i++) n = n * 256 + (d[i] ?? 0);
      return n % maxExclusive;
    },
  };
}

/** Collects dependencies and module contributions, then builds an independent server. */
export class ServerBuilder<S = unknown, A = unknown> {
  private logStore: LogStore | undefined;
  private clockSource: Clock | undefined;
  private roomLease: RoomLease | undefined;
  private algorithm: HashAlgorithm | undefined;
  private rngSource: ((room: RoomId, seq: number) => SeededRng) | undefined;
  private rolePermissions: Permissions = DEFAULT_PERMISSIONS;
  private rateLimitOptions: RateLimitOptions = DEFAULT_RATE_LIMIT;
  private errorSink: HookErrorSink | undefined;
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
  onHookError(sink: HookErrorSink): this { this.errorSink = sink; return this; }
  nodeId(id: string): this { this.node = id; return this; }
  leaseTtl(ttl: LogicalTime): this { this.ttl = ttl; return this; }
  idleTimeout(timeout: LogicalTime): this { this.idle = timeout; return this; }
  maxRooms(max: number): this { this.cap = max; return this; }
  /** Adds middleware that runs after the built-in stages, in registration order. */
  use(middleware: Middleware): this { this.extraMiddleware.push(middleware); return this; }
  hook(hook: LifecycleHook): this { this.extraHooks.push(hook); return this; }
  module(module: Module): this { module.install(this as unknown as ServerBuilder); return this; }

  build(): Server<S, A> {
    if (!this.clockSource) throw new Error("createServer: a clock is required");
    const clock = this.clockSource;
    const store = this.logStore ?? createMemoryLogStore();
    const alg = this.algorithm ?? createSha256();
    const header = createHeader({ appId: this.app.id, appVersion: this.app.version, hashAlgorithm: alg });
    const lease = this.roomLease ?? new InProcessRoomLease(clock);
    const rngFor = this.rngSource ?? ((room, seq) => hashedRng(alg, room, seq));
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
      hooks,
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
    return new Server<S, A>(registry, lease, leases, node, ttl);
  }
}

/** A running composition: rooms are opened on demand and owned through the lease. */
export class Server<S, A> {
  constructor(
    private readonly registry: RoomRegistry<S, A>,
    private readonly lease: RoomLease,
    private readonly leases: Map<RoomId, Lease>,
    private readonly node: string,
    private readonly ttl: LogicalTime,
  ) {}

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
