import { onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import type { MediaItem, PlayerSettings } from '../../shared/types';
import { api } from '../api';
import { setServerClock } from './useServerClock';

const POLL_MS = 15_000;

/**
 * Loads settings and the playlist for the player and keeps them current.
 * On network errors the last known state stays active.
 */
export function usePlayerData() {
  const settings = shallowRef<PlayerSettings | null>(null);
  const items = shallowRef<MediaItem[]>([]);
  const albums = ref<Record<string, string>>({});
  const loaded = ref(false);
  let version: string | undefined;
  let appVersion: string | undefined;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let failures = 0;
  let stopped = false;

  async function refresh() {
    try {
      const [s, p] = await Promise.all([api.settings(), api.playlist(version)]);
      setServerClock(s.serverNow, s.timeZone);
      // After an update on the server: load the new player (the position is kept)
      if (appVersion && s.version !== appVersion) {
        location.reload();
        return;
      }
      appVersion = s.version;
      if (!settings.value || settings.value.revision !== s.revision) settings.value = s;
      if (p) {
        version = p.version;
        items.value = p.items;
        albums.value = p.albums;
      }
      loaded.value = true;
      failures = 0;
    } catch (err) {
      failures++;
      console.warn('[PhotoFrame] Aktualisierung fehlgeschlagen', err);
    }
    if (stopped) return;
    // First load fails: retry quickly; otherwise the normal interval
    const delay = loaded.value ? POLL_MS : Math.min(5000 * 2 ** Math.min(failures, 4), POLL_MS);
    timer = setTimeout(refresh, delay);
  }

  function onVisible() {
    if (document.visibilityState === 'visible') {
      if (timer) clearTimeout(timer);
      void refresh();
    }
  }

  onMounted(() => {
    void refresh();
    document.addEventListener('visibilitychange', onVisible);
  });
  onBeforeUnmount(() => {
    stopped = true;
    if (timer) clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisible);
  });

  return { settings, items, albums, loaded };
}
