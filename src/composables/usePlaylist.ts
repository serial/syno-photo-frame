import type { QueueSnapshot } from '../../shared/queue';

/** Stores the playback position per device (localStorage, if available). */
export function useQueueStorage(key: string | undefined) {
  let available = false;
  if (key) {
    try {
      const probe = `${key}.probe`;
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      available = true;
    } catch {
      available = false;
    }
  }

  return {
    available,
    load(): QueueSnapshot | null {
      if (!available || !key) return null;
      try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as QueueSnapshot) : null;
      } catch {
        return null;
      }
    },
    save(snapshot: QueueSnapshot) {
      if (!available || !key) return;
      try {
        localStorage.setItem(key, JSON.stringify(snapshot));
      } catch {
        /* storage full or blocked: not critical */
      }
    },
    clear() {
      if (available && key) localStorage.removeItem(key);
    },
  };
}
