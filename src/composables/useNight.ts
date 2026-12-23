import { computed, onBeforeUnmount, ref } from 'vue';
import type { NightSettings } from '../../shared/types';
import { isNight } from '../../shared/night';

const TICK_MS = 5_000;

/** Current time and whether the night mode is active, by the clock of the display device. */
export function useNight(settings: () => NightSettings | undefined) {
  const now = ref(new Date());
  const tick = setInterval(() => (now.value = new Date()), TICK_MS);
  onBeforeUnmount(() => clearInterval(tick));

  const night = computed(() => {
    const s = settings();
    return s ? isNight(s, now.value) : false;
  });
  return { now, night };
}
