import type { NightSettings } from './types.js';

export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function minutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

/** Is the night mode active at this local time? The end is exclusive, ranges may cross midnight. */
export function isNight(night: NightSettings, date: Date): boolean {
  if (!night.enabled) return false;
  const now = date.getHours() * 60 + date.getMinutes();
  const start = minutes(night.start);
  const end = minutes(night.end);
  return start <= end ? now >= start && now < end : now >= start || now < end;
}
