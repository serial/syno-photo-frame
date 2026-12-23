import { computed, onBeforeUnmount, ref } from 'vue';
import type { NightSettings } from '../../shared/types';
import { isNight } from '../../shared/night';
import { useServerClock } from './useServerClock';

const TICK_MS = 5_000;

/** Current time and whether the night mode is active, by the clock of the server. */
export function useNight(settings: () => NightSettings | undefined) {
  const { currentTime, timeZone } = useServerClock();
  const now = ref(currentTime());
  const tick = setInterval(() => (now.value = currentTime()), TICK_MS);
  onBeforeUnmount(() => clearInterval(tick));

  const night = computed(() => {
    const s = settings();
    return s ? isNight(s, now.value, timeZone.value) : false;
  });
  return { now, night };
}
