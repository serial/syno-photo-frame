import { computed, ref } from 'vue';

/** Difference between server and device clock in ms; 0 until the server has answered. */
const offset = ref(0);
/** Time zone of the server; undefined = time zone of this device. */
const timeZone = ref<string | undefined>();

export function setServerClock(serverNow: number, zone: string | null) {
  offset.value = serverNow - Date.now();
  try {
    if (zone) new Intl.DateTimeFormat('de-DE', { timeZone: zone });
    timeZone.value = zone ?? undefined;
  } catch {
    timeZone.value = undefined; // zone unknown to an old browser
  }
}

/** All clocks on the frame follow the server, so a wrong tablet clock does not matter. */
export function useServerClock() {
  return {
    timeZone,
    currentTime: () => new Date(Date.now() + offset.value),
    timeFormat: computed(
      () => new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: timeZone.value }),
    ),
    dateFormat: computed(
      () =>
        new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: timeZone.value }),
    ),
  };
}
