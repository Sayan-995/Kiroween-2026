import type {
  AnchorAdapter,
  Checkpoint,
  LifecycleHook,
  Module,
  Receipt,
  ReceiptStore,
  RoomId,
  VerifyStep,
} from "@syncengine/contracts";

export const PACKAGE_NAME = "@syncengine/anchor";

/** Maps a checkpoint to the digest that gets published. Must be pure. */
export type DigestOf = (checkpoint: Checkpoint) => string;

/** Default digest: the chain head hash, which commits to every entry up to the checkpoint. */
export const chainHeadDigest: DigestOf = (checkpoint) => checkpoint.entryHash;

/** Called when publishing or storing a receipt fails. The log is never affected. */
export type AnchorErrorHandler = (room: RoomId, checkpoint: Checkpoint, error: unknown) => void;

export interface AnchorHookOptions {
  readonly digestOf?: DigestOf;
  readonly onError?: AnchorErrorHandler;
}

/** Lifecycle hook that anchors checkpoints in the background. */
export interface AnchorHook extends LifecycleHook {
  /** Resolves once every publication started so far has finished, successfully or not. */
  flush(): Promise<void>;
}

/**
 * Publishes each checkpoint digest through the adapter and stores the receipt.
 * `onCheckpoint` returns immediately; failures go to `onError` and never reach the caller.
 */
export function createAnchorHook(
  adapter: AnchorAdapter,
  receipts: ReceiptStore,
  options: AnchorHookOptions = {},
): AnchorHook {
  const digestOf = options.digestOf ?? chainHeadDigest;
  const pending = new Set<Promise<void>>();

  async function anchor(room: RoomId, checkpoint: Checkpoint): Promise<void> {
    try {
      const receipt = await adapter.publish(digestOf(checkpoint));
      await receipts.put(room, { ...receipt, seq: checkpoint.seq });
    } catch (error) {
      try {
        options.onError?.(room, checkpoint, error);
      } catch {
        // an error handler must not break the hook
      }
    }
  }

  return {
    onCheckpoint(room, checkpoint) {
      const task = anchor(room, checkpoint).finally(() => pending.delete(task));
      pending.add(task);
    },
    async flush() {
      while (pending.size > 0) await Promise.all([...pending]);
    },
  };
}

/** Anchor name recorded on receipts made without an external service. */
export const UNANCHORED = "unanchored";

/** True for a receipt that carries no external proof. */
export function isUnanchored(receipt: Receipt): boolean {
  return receipt.anchor === UNANCHORED;
}

/**
 * Fallback adapter for systems with no external anchor. It publishes nothing: the receipt
 * says "unanchored" with no proof, and `verify` accepts only that shape.
 */
export function createUnanchoredAdapter(): AnchorAdapter {
  return {
    name: UNANCHORED,
    async publish(digest) {
      return { seq: 0, digest, anchor: UNANCHORED, proof: null };
    },
    async verify(receipt) {
      return isUnanchored(receipt) && receipt.proof === null;
    },
  };
}

/** How a room's checkpoints are covered by anchors. */
export interface AnchorStatus {
  /** "anchored" when every receipt has external proof, "unanchored" when none has, else "partial". */
  readonly status: "anchored" | "partial" | "unanchored";
  readonly anchoredSeqs: readonly number[];
  readonly unanchoredSeqs: readonly number[];
}

/** Reports which receipts are externally anchored and which are the unanchored fallback. */
export async function getAnchorStatus(receipts: ReceiptStore, room: RoomId): Promise<AnchorStatus> {
  const all = await receipts.list(room);
  const anchoredSeqs = all.filter((r) => !isUnanchored(r)).map((r) => r.seq);
  const unanchoredSeqs = all.filter(isUnanchored).map((r) => r.seq);
  const status = unanchoredSeqs.length === 0 && anchoredSeqs.length > 0
    ? "anchored"
    : anchoredSeqs.length === 0
      ? "unanchored"
      : "partial";
  return { status, anchoredSeqs, unanchoredSeqs };
}

/**
 * Verify step: every stored receipt must be valid per the adapter and match its checkpoint. */
export function createAnchorVerifyStep(
  adapter: AnchorAdapter,
  receipts: ReceiptStore,
  room: RoomId,
  digestOf: DigestOf = chainHeadDigest,
): VerifyStep {
  return {
    name: "anchors",
    async run(ctx) {
      const expected = new Map<number, string>();
      if (ctx.checkpoints) {
        for await (const checkpoint of ctx.checkpoints()) expected.set(checkpoint.seq, digestOf(checkpoint));
      }
      for (const receipt of await receipts.list(room)) {
        const digest = expected.get(receipt.seq);
        if (ctx.checkpoints && digest !== receipt.digest) {
          return { failedAtSeq: receipt.seq, reason: "anchor receipt does not match the checkpoint digest" };
        }
        if (!(await adapter.verify(receipt))) {
          return { failedAtSeq: receipt.seq, reason: `anchor receipt rejected by ${adapter.name}` };
        }
      }
      return undefined;
    },
  };
}

export interface AnchorModuleOptions extends AnchorHookOptions {
  /** Room whose receipts the verify step checks. Without it no verify step is registered. */
  readonly verifyRoom?: RoomId;
}

/** Module that anchors checkpoints, keeps the receipts and adds the anchor verify step. */
export function createAnchorModule(
  adapter: AnchorAdapter,
  receipts: ReceiptStore,
  options: AnchorModuleOptions = {},
): Module {
  return {
    name: "anchor",
    install(host) {
      host.receiptStore(receipts);
      host.hook(createAnchorHook(adapter, receipts, options));
      if (options.verifyRoom !== undefined) {
        host.verifyStep(createAnchorVerifyStep(adapter, receipts, options.verifyRoom, options.digestOf));
      }
    },
  };
}
