import type { Seq, Transport } from "@syncengine/contracts";
import { createMessageTransport } from "@syncengine/transport";
import type { MessageTransport, ProtocolMessage } from "@syncengine/transport";

/** Connection lifecycle (R14). `idle` before `start`, `closed` after `close`. */
export type ConnectionState = "idle" | "connecting" | "joined" | "reconnecting" | "closed";

/** Cancels a scheduled callback. */
export type CancelTimer = () => void;

/** Timer port for reconnect backoff. Hosts map it to `setTimeout`; tests drive it by hand. */
export interface Scheduler {
  schedule(delayMs: number, callback: () => void): CancelTimer;
}

export interface BackoffPolicy {
  /** Delay before the first retry. */
  readonly baseMs: number;
  /** Upper bound of the exponential delay. */
  readonly maxMs: number;
  /** Fraction (0..1) of the delay that may be added as jitter. Default 0. */
  readonly jitter?: number;
}

export const DEFAULT_BACKOFF: BackoffPolicy = { baseMs: 250, maxMs: 30_000 };

export interface ConnectionOptions {
  readonly roomId: string;
  /** Creates a fresh client Transport per connection attempt. */
  readonly createTransport: () => Transport;
  readonly scheduler: Scheduler;
  /** Highest sequence applied locally; sent as `lastSeq` on every (re)join. */
  readonly lastSeq: () => Seq;
  readonly backoff?: BackoffPolicy;
  /** Injected source in [0, 1) used only for jitter. Default is deterministic (0). */
  readonly random?: () => number;
  /** Opaque credential sent with every join for the gateway's authenticator. */
  readonly credentials?: string;
  /** Hook point for server messages (mirror and catch-up handling attach here). */
  readonly onMessage?: (msg: ProtocolMessage) => void;
}

export type StateListener = (state: ConnectionState, previous: ConnectionState) => void;

/** Delay before retry number `attempt` (0-based): capped exponential plus injected jitter. */
export function backoffDelay(policy: BackoffPolicy, attempt: number, random: () => number): number {
  const exp = Math.min(policy.maxMs, policy.baseMs * 2 ** Math.min(attempt, 52));
  return exp + Math.floor(exp * (policy.jitter ?? 0) * random());
}

export interface SyncConnection {
  readonly state: ConnectionState;
  /** Opens the first connection. No-op unless `idle`. */
  start(): void;
  /** Stops reconnecting and closes the current connection. Terminal. */
  close(): void;
  /** Sends a message on the current connection; false when not joined. */
  send(msg: ProtocolMessage): boolean;
  /** Observes state changes; returns an unsubscribe function. */
  onStateChange(listener: StateListener): () => void;
}

/** Connection state machine: connect, join, and rejoin with `lastSeq` after drops. */
export function createConnection(options: ConnectionOptions): SyncConnection {
  const policy = options.backoff ?? DEFAULT_BACKOFF;
  const random = options.random ?? (() => 0);
  const listeners = new Set<StateListener>();
  let state: ConnectionState = "idle";
  let attempt = 0;
  let cancelTimer: CancelTimer | undefined;
  let active: { readonly link: MessageTransport; conn?: string } | undefined;

  const setState = (next: ConnectionState): void => {
    if (next === state) return;
    const previous = state;
    state = next;
    for (const l of [...listeners]) l(next, previous);
  };

  const connect = (): void => {
    const link = createMessageTransport(options.createTransport());
    const session: { readonly link: MessageTransport; conn?: string } = { link };
    active = session;
    const current = (): boolean => active === session && state !== "closed";
    link.listen({
      onConnect(conn) {
        if (!current()) return;
        session.conn = conn;
        link.send(conn, {
          type: "join",
          roomId: options.roomId,
          lastSeq: options.lastSeq(),
          ...(options.credentials !== undefined ? { credentials: options.credentials } : {}),
        });
        attempt = 0;
        setState("joined");
      },
      onMessage(_conn, msg) {
        if (current()) options.onMessage?.(msg);
      },
      onInvalid() {},
      onClose() {
        if (!current()) return;
        active = undefined;
        setState("reconnecting");
        cancelTimer = options.scheduler.schedule(backoffDelay(policy, attempt++, random), () => {
          cancelTimer = undefined;
          if (state === "reconnecting") connect();
        });
      },
    });
  };

  return {
    get state() {
      return state;
    },
    start() {
      if (state !== "idle") return;
      setState("connecting");
      connect();
    },
    close() {
      if (state === "closed") return;
      cancelTimer?.();
      cancelTimer = undefined;
      const session = active;
      active = undefined;
      setState("closed");
      if (session?.conn !== undefined) session.link.close(session.conn);
    },
    send(msg) {
      if (state !== "joined" || active?.conn === undefined) return false;
      active.link.send(active.conn, msg);
      return true;
    },
    onStateChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
