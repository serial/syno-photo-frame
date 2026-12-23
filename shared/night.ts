import type { NightSettings } from './types.js';

export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function minutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

/** Minutes since midnight, in the given zone or the local one. */
function minuteOfDay(date: Date, timeZone?: string): number {
  if (!timeZone) return date.getHours() * 60 + date.getMinutes();
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone });
  return minutes(time.format(date));
}

/** Is the night mode active at this time? The end is exclusive, ranges may cross midnight. */
export function isNight(night: NightSettings, date: Date, timeZone?: string): boolean {
  if (!night.enabled) return false;
  const now = minuteOfDay(date, timeZone);
  const start = minutes(night.start);
  const end = minutes(night.end);
  return start <= end ? now >= start && now < end : now >= start || now < end;
}
