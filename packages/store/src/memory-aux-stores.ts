/**
 * In-memory `SnapshotStore` and `ReceiptStore` (R3). Each instance owns its own
 * per-room state, so rooms are isolated and nothing is shared between instances.
 * Values are deep-copied on the way in and out so callers cannot mutate stored data.
 */
import type {
  Checkpoint,
  CheckpointStore,
  Receipt,
  ReceiptStore,
  RoomId,
  Seq,
  Snapshot,
  SnapshotStore,
} from "@syncengine/contracts";

/** Deep copy of a JSON-compatible value (snapshot state and receipt proofs are JSON by contract). */
function copy<T>(value: T): T {
  const text = JSON.stringify(value);
  return text === undefined ? value : (JSON.parse(text) as T);
}

/** Index of the first item whose seq is >= `seq` in an ascending-by-seq array. */
function lowerBound(items: readonly { readonly seq: Seq }[], seq: Seq): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((items[mid] as { seq: Seq }).seq < seq) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Inserts `item` keeping `items` ascending by seq; replaces an equal-seq item when `replace`. */
function insertBySeq<T extends { readonly seq: Seq }>(items: T[], item: T, replace: boolean): void {
  const at = lowerBound(items, item.seq);
  const existing = items[at];
  if (replace && existing !== undefined && existing.seq === item.seq) {
    items[at] = item;
  } else {
    items.splice(at, 0, item);
  }
}

export class MemorySnapshotStore implements SnapshotStore {
  private readonly rooms = new Map<RoomId, Snapshot[]>();

  put(room: RoomId, snapshot: Snapshot): Promise<void> {
    const snapshots = this.rooms.get(room) ?? [];
    insertBySeq(snapshots, copy(snapshot), true);
    this.rooms.set(room, snapshots);
    return Promise.resolve();
  }

  nearest(room: RoomId, seq: Seq): Promise<Snapshot | undefined> {
    const snapshots = this.rooms.get(room);
    if (snapshots === undefined) return Promise.resolve(undefined);
    // First index with seq > requested, then step back one.
    const found = snapshots[lowerBound(snapshots, seq + 1) - 1];
    return Promise.resolve(found === undefined ? undefined : copy(found));
  }
}

export class MemoryReceiptStore implements ReceiptStore {
  private readonly rooms = new Map<RoomId, Receipt[]>();

  put(room: RoomId, receipt: Receipt): Promise<void> {
    const receipts = this.rooms.get(room) ?? [];
    // Several receipts (for example from different anchors) may share a seq; keep arrival order.
    const stored = copy(receipt);
    receipts.splice(lowerBound(receipts, stored.seq + 1), 0, stored);
    this.rooms.set(room, receipts);
    return Promise.resolve();
  }

  list(room: RoomId): Promise<readonly Receipt[]> {
    return Promise.resolve((this.rooms.get(room) ?? []).map((r) => copy(r)));
  }
}

export class MemoryCheckpointStore implements CheckpointStore {
  private readonly rooms = new Map<RoomId, Checkpoint[]>();

  put(room: RoomId, checkpoint: Checkpoint): Promise<void> {
    const checkpoints = this.rooms.get(room) ?? [];
    insertBySeq(checkpoints, { ...checkpoint }, true);
    this.rooms.set(room, checkpoints);
    return Promise.resolve();
  }

  latest(room: RoomId): Promise<Checkpoint | undefined> {
    const last = this.rooms.get(room)?.at(-1);
    return Promise.resolve(last === undefined ? undefined : { ...last });
  }

  async *list(room: RoomId): AsyncGenerator<Checkpoint, void, undefined> {
    // Iterate a copy so puts during iteration do not disturb the stream.
    for (const checkpoint of [...(this.rooms.get(room) ?? [])]) {
      yield await Promise.resolve({ ...checkpoint });
    }
  }
}

/** Creates an empty, independent in-memory checkpoint store. */
export function createMemoryCheckpointStore(): CheckpointStore {
  return new MemoryCheckpointStore();
}

/** Creates an empty, independent in-memory snapshot store. */
export function createMemorySnapshotStore(): SnapshotStore {
  return new MemorySnapshotStore();
}

/** Creates an empty, independent in-memory receipt store. */
export function createMemoryReceiptStore(): ReceiptStore {
  return new MemoryReceiptStore();
}
