import type { Checkpoint, LifecycleHook, LogEntry, RoomId } from "@syncengine/contracts";

/** Which hook callback failed. */
export interface HookErrorInfo {
  readonly hook: number;
  readonly event: "onEntry" | "onCheckpoint" | "onClose";
  readonly room: RoomId;
}

/** Receives hook failures. Must not be relied on to throw; its own errors are ignored. */
export type HookErrorSink = (error: unknown, info: HookErrorInfo) => void;

/**
 * Fans lifecycle events out to hooks without ever blocking the caller.
 * Each hook has its own serial queue: events reach one hook in the order they
 * were dispatched, while a slow or failing hook cannot delay another hook or
 * the room loop. Dispatch methods return synchronously.
 */
export class HookDispatcher {
  private readonly tails: Promise<void>[];

  constructor(
    private readonly hooks: readonly LifecycleHook[],
    private readonly onError: HookErrorSink,
  ) {
    this.tails = hooks.map(() => Promise.resolve());
  }

  entry(room: RoomId, entry: LogEntry): void {
    this.fire("onEntry", room, (h) => h.onEntry?.(room, entry));
  }

  checkpoint(room: RoomId, checkpoint: Checkpoint): void {
    this.fire("onCheckpoint", room, (h) => h.onCheckpoint?.(room, checkpoint));
  }

  close(room: RoomId): void {
    this.fire("onClose", room, (h) => h.onClose?.(room));
  }

  /** Resolves once every hook has drained the events dispatched so far. */
  async idle(): Promise<void> {
    await Promise.all([...this.tails]);
  }

  private fire(
    event: HookErrorInfo["event"],
    room: RoomId,
    call: (hook: LifecycleHook) => void | Promise<void>,
  ): void {
    this.hooks.forEach((hook, i) => {
      this.tails[i] = (this.tails[i] as Promise<void>).then(async () => {
        try {
          await call(hook);
        } catch (error) {
          this.report(error, { hook: i, event, room });
        }
      });
    });
  }

  private report(error: unknown, info: HookErrorInfo): void {
    try {
      this.onError(error, info);
    } catch {
      // a failing sink must not affect the queue
    }
  }
}
