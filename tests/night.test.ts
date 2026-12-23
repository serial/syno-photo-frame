import { describe, expect, it } from 'vitest';
import { isNight } from '../shared/night';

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

  it('ist ausgeschaltet nie aktiv', () => {
    expect(isNight({ ...night, enabled: false }, at(23))).toBe(false);
  });
});
