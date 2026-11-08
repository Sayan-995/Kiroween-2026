export type MailboxHandler<T, R> = (message: T) => Promise<R> | R;

export interface MailboxOptions {
  /** Maximum queued (not yet started) messages. Unbounded when omitted. */
  readonly capacity?: number;
}

export class MailboxFullError extends Error {
  constructor(capacity: number) {
    super(`mailbox full (capacity ${capacity})`);
    this.name = "MailboxFullError";
  }
}

export class MailboxClosedError extends Error {
  constructor() {
    super("mailbox closed");
    this.name = "MailboxClosedError";
  }
}

interface Envelope<T, R> {
  readonly message: T;
  readonly resolve: (value: R) => void;
  readonly reject: (reason: unknown) => void;
}

/**
 * Single-writer queue for one room. Messages are handled strictly one at a
 * time in arrival order, so the handler never runs concurrently with itself.
 * A handler failure rejects only that message; later messages still run.
 */
export class Mailbox<T, R = void> {
  private readonly queue: Envelope<T, R>[] = [];
  private readonly handler: MailboxHandler<T, R>;
  private readonly capacity: number;
  private running = false;
  private closed = false;
  private idleWaiters: (() => void)[] = [];

  constructor(handler: MailboxHandler<T, R>, options: MailboxOptions = {}) {
    this.handler = handler;
    this.capacity = options.capacity ?? Number.POSITIVE_INFINITY;
  }

  get pending(): number {
    return this.queue.length;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  enqueue(message: T): Promise<R> {
    if (this.closed) return Promise.reject(new MailboxClosedError());
    if (this.queue.length >= this.capacity) {
      return Promise.reject(new MailboxFullError(this.capacity));
    }
    return new Promise<R>((resolve, reject) => {
      this.queue.push({ message, resolve, reject });
      if (!this.running) void this.drain();
    });
  }

  /** Stops accepting messages; already queued messages still complete. */
  close(): void {
    this.closed = true;
  }

  /** Resolves once the queue is empty and nothing is running. */
  idle(): Promise<void> {
    if (!this.running && this.queue.length === 0) return Promise.resolve();
    return new Promise<void>((resolve) => this.idleWaiters.push(resolve));
  }

  private async drain(): Promise<void> {
    this.running = true;
    try {
      for (let next = this.queue.shift(); next; next = this.queue.shift()) {
        try {
          next.resolve(await this.handler(next.message));
        } catch (error) {
          next.reject(error);
        }
      }
    } finally {
      this.running = false;
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      for (const w of waiters) w();
    }
  }
}
