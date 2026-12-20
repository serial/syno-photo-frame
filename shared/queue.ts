import type { MediaItem, PlaybackOrder } from './types.js';

export type Rng = () => number;

export function shuffle<T>(list: T[], rng: Rng = Math.random): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Sort key for capture time; items without a date go last. */
function timeOf(item: MediaItem): number {
  return item.takenAt ? Date.parse(item.takenAt) : Number.NaN;
}

export function buildOrder(items: MediaItem[], order: PlaybackOrder, rng: Rng = Math.random): string[] {
  const ids = items.map((i) => i.id);
  switch (order) {
    case 'shuffle':
      return shuffle(ids, rng);
    case 'album':
      return ids;
    case 'newest':
    case 'oldest': {
      const dir = order === 'newest' ? -1 : 1;
      return [...items]
        .sort((a, b) => {
          const ta = timeOf(a);
          const tb = timeOf(b);
          if (Number.isNaN(ta) && Number.isNaN(tb)) return 0;
          if (Number.isNaN(ta)) return 1;
          if (Number.isNaN(tb)) return -1;
          return (ta - tb) * dir;
        })
        .map((i) => i.id);
    }
  }
}

export interface QueueOptions {
  order: PlaybackOrder;
  repeat: boolean;
  /** Shuffle: no repeat before every item has been shown once. */
  avoidDuplicates: boolean;
}

export interface QueueSnapshot {
  order: PlaybackOrder;
  ids: string[];
  /** Index of the item shown last (-1 = none yet). */
  position: number;
}

/**
 * Playback order. Pure logic without DOM, so it can be tested.
 * Survives playlist updates and can be saved and restored.
 */
export class PlaybackQueue {
  private items = new Map<string, MediaItem>();
  private ids: string[] = [];
  private position = -1;
  private opts: QueueOptions;

  constructor(items: MediaItem[], opts: QueueOptions, private readonly rng: Rng = Math.random, snapshot?: QueueSnapshot | null) {
    this.opts = { ...opts };
    this.setItemMap(items);
    if (snapshot && snapshot.order === opts.order && Array.isArray(snapshot.ids)) {
      this.ids = snapshot.ids;
      this.position = Math.min(snapshot.position, snapshot.ids.length - 1);
      this.reconcile();
    } else {
      this.ids = buildOrder(items, opts.order, rng);
    }
  }

  get size(): number {
    return this.ids.length;
  }

  /** Index of the item shown last (-1 = none yet). */
  get currentIndex(): number {
    return this.position;
  }

  get currentId(): string | undefined {
    return this.ids[this.position];
  }

  snapshot(): QueueSnapshot {
    return { order: this.opts.order, ids: [...this.ids], position: this.position };
  }

  private setItemMap(items: MediaItem[]) {
    this.items = new Map(items.map((i) => [i.id, i]));
  }

  /** Next item; null if the list is empty or finished (repeat off). */
  next(): MediaItem | null {
    if (this.ids.length === 0) return null;

    if (this.opts.order === 'shuffle' && !this.opts.avoidDuplicates) {
      // Pure random, but never the same item twice in a row
      let idx = Math.floor(this.rng() * this.ids.length);
      if (this.ids.length > 1 && idx === this.position) idx = (idx + 1) % this.ids.length;
      this.position = idx;
      return this.items.get(this.ids[idx]) ?? null;
    }

    if (this.position + 1 >= this.ids.length) {
      if (!this.opts.repeat) return null;
      const last = this.currentId;
      this.ids = buildOrder([...this.items.values()], this.opts.order, this.rng);
      // A new round should not start with the item just shown
      if (this.ids.length > 1 && this.ids[0] === last) {
        const swap = 1 + Math.floor(this.rng() * (this.ids.length - 1));
        [this.ids[0], this.ids[swap]] = [this.ids[swap], this.ids[0]];
      }
      this.position = -1;
    }
    this.position++;
    return this.items.get(this.ids[this.position]) ?? null;
  }

  /** Applies a new media list: removes deleted items, inserts new ones. */
  update(items: MediaItem[]) {
    this.setItemMap(items);
    this.reconcile();
  }

  setOptions(opts: QueueOptions) {
    const orderChanged = opts.order !== this.opts.order;
    this.opts = { ...opts };
    if (orderChanged) {
      const current = this.currentId;
      this.ids = buildOrder([...this.items.values()], opts.order, this.rng);
      if (opts.order === 'shuffle') {
        this.position = -1;
      } else {
        // Sorted: continue after the current item
        this.position = current ? this.ids.indexOf(current) : -1;
      }
    }
  }

  private reconcile() {
    const current = this.currentId;
    const known = new Set<string>();
    const kept: string[] = [];
    for (const id of this.ids) {
      if (this.items.has(id) && !known.has(id)) {
        kept.push(id);
        known.add(id);
      }
    }
    const added = [...this.items.keys()].filter((id) => !known.has(id));

    // Recompute position: the last shown item, or the one before it if it was deleted
    let pos = current ? kept.indexOf(current) : -1;
    if (current && pos === -1) {
      const before = this.ids.slice(0, this.position).filter((id) => known.has(id));
      pos = before.length - 1;
    }

    if (this.opts.order === 'shuffle') {
      // Insert new items at random points in the not-yet-played rest
      for (const id of shuffle(added, this.rng)) {
        const at = pos + 1 + Math.floor(this.rng() * (kept.length - pos));
        kept.splice(at, 0, id);
      }
      this.ids = kept;
      this.position = pos;
    } else {
      // Sorted modes: rebuild the order, continue after the current item
      this.ids = buildOrder([...this.items.values()], this.opts.order, this.rng);
      this.position = current && this.items.has(current) ? this.ids.indexOf(current) : Math.min(pos, this.ids.length - 1);
    }
  }
}
