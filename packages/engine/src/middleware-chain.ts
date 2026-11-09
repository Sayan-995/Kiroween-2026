import type {
  Middleware,
  MiddlewareContext,
  Next,
  Outcome,
  SignedAction,
} from "@syncengine/contracts";

/** Thrown when a middleware calls `next` more than once in a single `handle` call. */
export class NextCalledTwiceError extends Error {
  constructor() {
    super("middleware called next() more than once");
    this.name = "NextCalledTwiceError";
  }
}

/** Final step run after every middleware has passed the action through. */
export type Terminal = (env: SignedAction, ctx: MiddlewareContext) => Promise<Outcome>;

/**
 * Runs middleware in registration order, outermost first. Holds only an immutable
 * snapshot of its stages, so one chain can serve many rooms concurrently.
 */
export class MiddlewareChain {
  private readonly stages: readonly Middleware[];

  constructor(stages: readonly Middleware[] = []) {
    this.stages = Object.freeze([...stages]);
  }

  /** Returns a new chain with `stage` appended; the receiver is unchanged. */
  use(stage: Middleware): MiddlewareChain {
    return new MiddlewareChain([...this.stages, stage]);
  }

  get length(): number {
    return this.stages.length;
  }

  run(env: SignedAction, ctx: MiddlewareContext, terminal: Terminal): Promise<Outcome> {
    const stages = this.stages;
    const dispatch = (index: number): Promise<Outcome> => {
      const stage = stages[index];
      if (stage === undefined) return terminal(env, ctx);
      let called = false;
      const next: Next = () => {
        if (called) return Promise.reject(new NextCalledTwiceError());
        called = true;
        return dispatch(index + 1);
      };
      try {
        return stage.handle(env, ctx, next);
      } catch (err) {
        return Promise.reject(err);
      }
    };
    return dispatch(0);
  }
}
