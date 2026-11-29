import type {
  Action,
  RoomId,
  Seq,
  SignedAction,
  Transport,
} from "@syncengine/contracts";
import type {
  ActionResult,
  BackoffPolicy,
  ReplayResult,
  Scheduler,
  StateListener,
  SyncClient,
  SyncClientOptions,
} from "@syncengine/client";
import { createSyncClient } from "@syncengine/client";
import { createSha256, rngForEntry } from "@syncengine/canonical";
import { createWsClientTransport, decodeMessage } from "@syncengine/transport";
import { whiteboardApp } from "../domain/app.js";
import { BoardHistory } from "./board-history.js";
import type { Shape, StyleShapePayload, WhiteboardAction, WhiteboardState } from "../domain/types.js";

export type WhiteboardEphemeralPayload =
  | {
      readonly type: "drag_preview";
      readonly id: string;
      readonly x: number;
      readonly y: number;
      readonly actor: string;
    }
  | {
      readonly type: "drag_end";
      readonly id: string;
      readonly actor: string;
    }
  | {
      readonly type: "cursor";
      readonly x: number;
      readonly y: number;
      readonly actor: string;
      readonly color?: string | undefined;
    }
  | {
      readonly type: "presence_ping";
      readonly actor: string;
      readonly color?: string | undefined;
    }
  | {
      readonly type: "presence_leave";
      readonly actor: string;
    };

export function isWhiteboardEphemeralPayload(val: unknown): val is WhiteboardEphemeralPayload {
  if (typeof val !== "object" || val === null) return false;
  const p = val as Record<string, unknown>;
  if (p.type === "drag_preview") {
    return (
      typeof p.id === "string" &&
      typeof p.x === "number" &&
      typeof p.y === "number" &&
      typeof p.actor === "string"
    );
  }
  if (p.type === "drag_end") {
    return typeof p.id === "string" && typeof p.actor === "string";
  }
  if (p.type === "cursor") {
    return (
      typeof p.x === "number" &&
      typeof p.y === "number" &&
      typeof p.actor === "string" &&
      (p.color === undefined || typeof p.color === "string")
    );
  }
  if (p.type === "presence_ping") {
    return (
      typeof p.actor === "string" &&
      (p.color === undefined || typeof p.color === "string")
    );
  }
  if (p.type === "presence_leave") {
    return typeof p.actor === "string";
  }
  return false;
}

export interface WhiteboardClientOptions {
  readonly roomId: RoomId;
  readonly actor: string;
  readonly credentials?: string | undefined;
  readonly url?: string | undefined;
  readonly createTransport?: (() => Transport) | undefined;
  readonly transport?: Transport | undefined;
  readonly scheduler?: Scheduler | undefined;
  readonly backoff?: BackoffPolicy | undefined;
  readonly newActionId?: (() => string) | undefined;
  readonly sign?: ((action: Action) => SignedAction) | undefined;
}

export interface PeerDragPreview {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly actor: string;
}

export interface PeerCursor {
  readonly x: number;
  readonly y: number;
  readonly actor: string;
  readonly color?: string | undefined;
  readonly lastSeen: number;
}

export interface PeerPresence {
  readonly actor: string;
  readonly color?: string | undefined;
  readonly lastSeen: number;
  readonly cursor?: { readonly x: number; readonly y: number } | undefined;
}

export interface WhiteboardClient {
  readonly client: SyncClient<WhiteboardState>;
  readonly actor: string;
  readonly roomId: RoomId;
  /** Who changed what, derived from every applied log entry (blame). */
  readonly history: BoardHistory;

  // Lifecycle
  start(): void;
  close(): void;

  // Authoritative State
  getState(): WhiteboardState;
  getHeadSeq(): Seq;
  requestReplay(seq: Seq): Promise<ReplayResult<WhiteboardState>>;
  onChange(listener: (state: WhiteboardState, seq: Seq) => void): () => void;
  onConnectionChange(listener: StateListener): () => void;
  /** Observes the server refusing this client's join (for example "canvas not found"). */
  onJoinRefused(listener: (reason: string) => void): () => void;

  // Ephemeral Presence
  onEphemeral(
    listener: (event: { readonly from: string; readonly payload: WhiteboardEphemeralPayload }) => void
  ): () => void;
  getPeerDragPreviews(): ReadonlyMap<string, PeerDragPreview>;
  getPeerCursors(): ReadonlyMap<string, PeerCursor>;
  getPeerPresence(): ReadonlyMap<string, PeerPresence>;
  sendCursor(x: number, y: number, color?: string | undefined): boolean;
  sendPresencePing(color?: string | undefined): boolean;
  sendPresenceLeave(): boolean;
  sendDragPreview(id: string, x: number, y: number): boolean;

  // Authoritative Actions
  createShape(shape: Shape): Promise<ActionResult>;
  moveShape(id: string, dx: number, dy: number): Promise<ActionResult>;
  /** `x`/`y` move the top-left corner in the same action, for resizes from the top or left. */
  resizeShape(id: string, width: number, height: number, x?: number, y?: number): Promise<ActionResult>;
  labelShape(id: string, label: string): Promise<ActionResult>;
  styleShape(id: string, style: Omit<StyleShapePayload, "id">): Promise<ActionResult>;
  deleteShape(id: string): Promise<ActionResult>;
  restoreShape(id: string): Promise<ActionResult>;
  claimElement(id: string): Promise<ActionResult>;
  releaseElement(id: string): Promise<ActionResult>;
  restoreBoard(targetSeq: number, snapshotState: WhiteboardState): Promise<ActionResult>;

  // Coordinated Drag Lifecycle
  startDrag(id: string): Promise<ActionResult>;
  endDrag(id: string, dx: number, dy: number): Promise<ActionResult>;
  cancelDrag(id: string): Promise<ActionResult>;
}

const defaultScheduler: Scheduler = {
  schedule: (delayMs: number, callback: () => void) => {
    const handle = setTimeout(callback, delayMs);
    return () => clearTimeout(handle);
  },
};

export function createWhiteboardClient(options: WhiteboardClientOptions): WhiteboardClient {
  const actor = options.actor;
  const roomId = options.roomId;

  let createTransport = options.createTransport;
  if (!createTransport && options.transport) {
    const t = options.transport;
    createTransport = () => t;
  } else if (!createTransport && options.url) {
    const url = options.url;
    createTransport = () => createWsClientTransport({ url });
  }

  if (!createTransport) {
    throw new Error("createWhiteboardClient requires transport, createTransport, or url");
  }

  // The sync client ignores join rejects, so watch the wire for them without changing what it sees.
  const joinRefusedListeners = new Set<(reason: string) => void>();
  const baseTransport = createTransport;
  const watchedTransport = (): Transport => {
    const t = baseTransport();
    return {
      listen: (handler) =>
        t.listen({
          ...handler,
          onMessage(conn, raw) {
            // Cheap substring test first so cursor and entry traffic is not parsed twice.
            const decoded = typeof raw === "string" && raw.includes('"join"') ? decodeMessage(raw) : undefined;
            if (
              decoded?.ok &&
              decoded.message.type === "reject" &&
              decoded.message.actionId === "join" &&
              decoded.message.roomId === roomId
            ) {
              for (const l of [...joinRefusedListeners]) l(decoded.message.rejection.message);
            }
            handler.onMessage(conn, raw);
          },
        }),
      send: (conn, msg) => t.send(conn, msg),
      close: (conn) => t.close(conn),
    };
  };


  const sha = createSha256();
  const rngFor = (seq: number) => rngForEntry(sha, roomId, seq);

  const clientOpts: SyncClientOptions<WhiteboardState, WhiteboardAction> = {
    roomId,
    actor,
    app: whiteboardApp,
    rngFor,
    scheduler: options.scheduler ?? defaultScheduler,
    createTransport: watchedTransport,
    newActionId: options.newActionId ?? (() => globalThis.crypto.randomUUID()),
    ...(options.credentials !== undefined ? { credentials: options.credentials } : {}),
    ...(options.backoff !== undefined ? { backoff: options.backoff } : {}),
    ...(options.sign !== undefined ? { sign: options.sign } : {}),
  };

  const client = createSyncClient<WhiteboardState, WhiteboardAction>(clientOpts);

  const peerDragPreviews = new Map<string, PeerDragPreview>();
  const peerCursors = new Map<string, PeerCursor>();
  const peerPresence = new Map<string, PeerPresence>();
  const ephemeralListeners = new Set<
    (event: { readonly from: string; readonly payload: WhiteboardEphemeralPayload }) => void
  >();
  const changeListeners = new Set<(state: WhiteboardState, seq: Seq) => void>();

  const unsubscribeEphemeral = client.onEphemeral((rawEvent) => {
    if (isWhiteboardEphemeralPayload(rawEvent.payload)) {
      const payload = rawEvent.payload;
      const now = Date.now();

      if (payload.type === "drag_preview") {
        peerDragPreviews.set(payload.id, {
          id: payload.id,
          x: payload.x,
          y: payload.y,
          actor: payload.actor,
        });
      } else if (payload.type === "drag_end") {
        peerDragPreviews.delete(payload.id);
      } else if (payload.type === "cursor") {
        peerCursors.set(payload.actor, {
          x: payload.x,
          y: payload.y,
          actor: payload.actor,
          lastSeen: now,
          ...(payload.color !== undefined ? { color: payload.color } : {}),
        });
        peerPresence.set(payload.actor, {
          actor: payload.actor,
          lastSeen: now,
          cursor: { x: payload.x, y: payload.y },
          ...(payload.color !== undefined ? { color: payload.color } : {}),
        });
      } else if (payload.type === "presence_ping") {
        const existing = peerPresence.get(payload.actor);
        peerPresence.set(payload.actor, {
          actor: payload.actor,
          lastSeen: now,
          cursor: existing?.cursor,
          color: payload.color ?? existing?.color,
        });
      } else if (payload.type === "presence_leave") {
        peerCursors.delete(payload.actor);
        peerPresence.delete(payload.actor);
      }

      const event = { from: rawEvent.from, payload };
      for (const listener of [...ephemeralListeners]) {
        listener(event);
      }
    }
  });

  let headSeq: Seq = 0;
  const history = new BoardHistory();

  const unsubscribeChange = client.onChange((state, seq, entry, before) => {
    headSeq = seq;
    history.record(entry, before, state);
    // Purge ghost drag preview for shapes whose claims have been released or expired
    for (const [shapeId] of peerDragPreviews) {
      if (!state.claims[shapeId]) {
        peerDragPreviews.delete(shapeId);
      }
    }
    for (const listener of [...changeListeners]) {
      listener(state, seq);
    }
  });

  return {
    client,
    actor,
    roomId,
    history,

    start: () => client.start(),
    close: () => {
      unsubscribeEphemeral();
      unsubscribeChange();
      client.close();
    },

    getState: () => client.getState(),
    getHeadSeq: () => headSeq,
    requestReplay: (seq) => client.requestReplay<WhiteboardState>(seq),
    onChange: (listener) => {
      changeListeners.add(listener);
      return () => void changeListeners.delete(listener);
    },
    onConnectionChange: (listener) => client.onStateChange(listener),
    onJoinRefused: (listener) => {
      joinRefusedListeners.add(listener);
      return () => void joinRefusedListeners.delete(listener);
    },

    onEphemeral: (listener) => {
      ephemeralListeners.add(listener);
      return () => void ephemeralListeners.delete(listener);
    },
    getPeerDragPreviews: () => peerDragPreviews,
    getPeerCursors: () => peerCursors,
    getPeerPresence: () => peerPresence,

    sendCursor: (x, y, color) => {
      const payload: WhiteboardEphemeralPayload = {
        type: "cursor",
        x: Math.round(x),
        y: Math.round(y),
        actor,
        ...(color !== undefined ? { color } : {}),
      };
      return client.sendEphemeral(payload);
    },

    sendPresencePing: (color) => {
      const payload: WhiteboardEphemeralPayload = {
        type: "presence_ping",
        actor,
        ...(color !== undefined ? { color } : {}),
      };
      return client.sendEphemeral(payload);
    },

    sendPresenceLeave: () => {
      const payload: WhiteboardEphemeralPayload = {
        type: "presence_leave",
        actor,
      };
      return client.sendEphemeral(payload);
    },

    sendDragPreview: (id, x, y) => {
      const payload: WhiteboardEphemeralPayload = {
        type: "drag_preview",
        id,
        x: Math.round(x),
        y: Math.round(y),
        actor,
      };
      return client.sendEphemeral(payload);
    },

    createShape: (shape) => client.submit({ type: "create_shape", payload: { shape } }),
    moveShape: (id, dx, dy) =>
      client.submit({
        type: "move_shape",
        payload: { id, dx: Math.round(dx), dy: Math.round(dy) },
      }),
    resizeShape(id, width, height, x, y) {
      return client.submit({
        type: "resize_shape",
        payload: {
          id,
          width: Math.round(width),
          height: Math.round(height),
          ...(x !== undefined ? { x: Math.round(x) } : {}),
          ...(y !== undefined ? { y: Math.round(y) } : {}),
        },
      });
    },
    labelShape: (id, label) => client.submit({ type: "label_shape", payload: { id, label } }),
    styleShape: (id, style) => client.submit({ type: "style_shape", payload: { ...style, id } }),
    deleteShape: (id) => client.submit({ type: "delete_shape", payload: { id } }),
    restoreShape: (id) => client.submit({ type: "restore_shape", payload: { id } }),
    claimElement: (id) => client.submit({ type: "claim_element", payload: { id } }),
    releaseElement: (id) => client.submit({ type: "release_element", payload: { id } }),
    restoreBoard: (targetSeq, snapshotState) =>
      client.submit({ type: "restore_board", payload: { targetSeq, snapshotState } }),

    startDrag: (id) => client.submit({ type: "claim_element", payload: { id } }),

    endDrag: async (id, dx, dy) => {
      client.sendEphemeral({ type: "drag_end", id, actor });
      const roundedDx = Math.round(dx);
      const roundedDy = Math.round(dy);

      if (roundedDx !== 0 || roundedDy !== 0) {
        const moveResult = await client.submit({
          type: "move_shape",
          payload: { id, dx: roundedDx, dy: roundedDy },
        });
        await client.submit({ type: "release_element", payload: { id } });
        return moveResult;
      }

      return client.submit({ type: "release_element", payload: { id } });
    },

    cancelDrag: async (id) => {
      client.sendEphemeral({ type: "drag_end", id, actor });
      return client.submit({ type: "release_element", payload: { id } });
    },
  };
}
