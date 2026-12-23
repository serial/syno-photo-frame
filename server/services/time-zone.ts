const UTC_NAMES = ['UTC', 'GMT', 'Etc/UTC', 'Etc/GMT', 'Etc/UCT', 'Etc/Universal', 'Etc/Zulu', 'UCT', 'Universal', 'Zulu'];

/**
 * Time zone for the clocks on the frame. Servers often run on UTC because nobody
 * set a zone; null then means: use the time zone of the display device.
 */
export function frameTimeZone(zone = Intl.DateTimeFormat().resolvedOptions().timeZone): string | null {
  return !zone || UTC_NAMES.includes(zone) ? null : zone;
}
