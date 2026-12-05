import { describe, expect, it } from 'vitest';
import {
  formatHumanSchedule,
  formatLocalDateTime,
  getSchedulePresets,
  mapRideOptionToScheduleCategory,
  parseLocalDateTime,
  shiftLocalDateTime,
  validateScheduleAddresses,
  validateScheduleWindow
} from './scheduledRide';

describe('scheduledRide domain helpers', () => {
  it('parses valid local dates and rejects calendar overflows', () => {
    const parsed = parseLocalDateTime('2026-12-06 09:30');
    expect(parsed).toBeTruthy();
    expect(parseLocalDateTime('2026-02-30 09:30')).toBeNull();
    expect(parseLocalDateTime('not-a-date')).toBeNull();
  });

  it('validates the 30-minute to 30-day window boundaries', () => {
    const now = new Date('2026-12-06T00:00:00.000Z').getTime();
    const tooSoonIso = new Date(now + 10 * 60 * 1000).toISOString();
    expect(validateScheduleWindow(tooSoonIso, now)).toMatchObject({ ok: false, reason: 'too_soon' });

    const okIso = new Date(now + 2 * 60 * 60 * 1000).toISOString();
    expect(validateScheduleWindow(okIso, now)).toEqual({ ok: true, leadMinutes: 120 });

    const tooFarIso = new Date(now + 35 * 24 * 60 * 60 * 1000).toISOString();
    expect(validateScheduleWindow(tooFarIso, now)).toMatchObject({ ok: false, reason: 'too_far' });
  });

  it('omits Tonight 9 PM preset when past 8:15 PM local time', () => {
    const lateNight = new Date(2026, 11, 6, 22, 10, 0, 0).getTime();
    const latePresets = getSchedulePresets(lateNight);
    expect(latePresets.some((p) => p.id === 'tonight9')).toBe(false);

    const morning = new Date(2026, 11, 6, 10, 0, 0, 0).getTime();
    const morningPresets = getSchedulePresets(morning);
    expect(morningPresets.some((p) => p.id === 'tonight9')).toBe(true);
  });

  it('shifts time safely and rejects duplicate or short addresses', () => {
    const now = new Date(2026, 11, 6, 1, 0, 0, 0).getTime();
    const initial = formatLocalDateTime(new Date(now + 40 * 60 * 1000));
    const clampedBack = shiftLocalDateTime(initial, -30, now);
    const parsedBack = parseLocalDateTime(clampedBack);
    expect(parsedBack).toBeTruthy();
    expect(Date.parse(parsedBack!) - now).toBeGreaterThanOrEqual(34 * 60 * 1000);

    expect(validateScheduleAddresses('Abc', 'Gachibowli')).toContain('pickup');
    expect(validateScheduleAddresses('HITEC City', 'hitec city')).toContain('same');
    expect(validateScheduleAddresses('Mindspace Gate 4', 'Gachibowli DLF')).toBeNull();
    expect(formatHumanSchedule(new Date(now + 90 * 60 * 1000).toISOString(), now)).toContain('In 1h 30m');
    expect(mapRideOptionToScheduleCategory('comfort')).toBe('premium');
  });
});
