import { describe, expect, it } from 'vitest';
import { isNight } from '../shared/night';
import { frameTimeZone } from '../server/services/time-zone';

const at = (h: number, m = 0) => new Date(2026, 0, 15, h, m);
const night = { enabled: true, start: '22:00', end: '07:00', clock: false };

describe('isNight', () => {
  it('gilt über Mitternacht, Ende ausgeschlossen', () => {
    expect(isNight(night, at(21, 59))).toBe(false);
    expect(isNight(night, at(22))).toBe(true);
    expect(isNight(night, at(0))).toBe(true);
    expect(isNight(night, at(6, 59))).toBe(true);
    expect(isNight(night, at(7))).toBe(false);
  });

  it('gilt auch innerhalb eines Tages', () => {
    const noon = { ...night, start: '12:00', end: '14:30' };
    expect(isNight(noon, at(11, 59))).toBe(false);
    expect(isNight(noon, at(14, 29))).toBe(true);
    expect(isNight(noon, at(14, 30))).toBe(false);
  });

  it('rechnet in der Zeitzone des Servers, mit Sommerzeit', () => {
    const winter = new Date('2026-01-15T21:00:00Z');
    const summer = new Date('2026-07-15T20:00:00Z');
    expect(isNight(night, winter, 'Europe/Berlin')).toBe(true);
    expect(isNight(night, winter, 'UTC')).toBe(false);
    expect(isNight(night, summer, 'Europe/Berlin')).toBe(true);
    expect(isNight(night, new Date('2026-01-15T23:00:00Z'), 'Europe/Berlin')).toBe(true); // midnight
  });

  it('übernimmt UTC nicht als Zeitzone', () => {
    expect(frameTimeZone('Etc/UTC')).toBeNull();
    expect(frameTimeZone('Europe/Berlin')).toBe('Europe/Berlin');
  });

  it('ist ausgeschaltet nie aktiv', () => {
    expect(isNight({ ...night, enabled: false }, at(23))).toBe(false);
  });
});
