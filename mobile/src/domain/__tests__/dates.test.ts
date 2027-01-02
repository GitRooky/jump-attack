import { addDays, atClock, daysBetween, isoOfParts, mondayOf, parseClock, shortDate, toClock, toISODate, weekday } from '../dates';

describe('dates', () => {
  it('formats the local calendar day', () => {
    expect(toISODate(new Date(2026, 9, 19, 23, 30))).toBe('2026-10-19');
  });

  it('makes a day out of the 年 月 日 a person types, and refuses one that is no day', () => {
    expect(isoOfParts(2026, 11, 8)).toBe('2026-11-08');
    expect(isoOfParts(2026, 2, 29)).toBe(''); // 2026 is no leap year
    expect(isoOfParts(2024, 2, 29)).toBe('2024-02-29');
    expect(isoOfParts(2026, 4, 31)).toBe(''); // April has no 31st
    expect(isoOfParts(2026, 0, 8)).toBe('');
    expect(isoOfParts(2026, 13, 8)).toBe('');
    expect(isoOfParts(2026, 11, 0)).toBe('');
    expect(isoOfParts(1899, 12, 31)).toBe(''); // outside a training log's years
    expect(isoOfParts(2026.5, 11, 8)).toBe('');
  });

  it('adds days across month and year ends', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('counts days between dates', () => {
    expect(daysBetween('2026-10-19', '2026-10-26')).toBe(7);
    expect(daysBetween('2026-10-26', '2026-10-19')).toBe(-7);
  });

  it('numbers weekdays from Monday', () => {
    expect(weekday('2026-10-19')).toBe(1); // Monday
    expect(weekday('2026-10-25')).toBe(7); // Sunday
    expect(mondayOf('2026-10-25')).toBe('2026-10-19');
    expect(mondayOf('2026-10-19')).toBe('2026-10-19');
  });

  it('writes short Chinese dates', () => {
    expect(shortDate('2026-10-21')).toBe('2026-10-21 周三');
  });

  it('reads and writes the clock time a session started at', () => {
    expect(toClock(new Date(2026, 9, 19, 18, 5))).toBe('18:05');
    expect(toClock(new Date(Number.NaN))).toBe('');
    expect(parseClock('18:30')).toEqual({ ok: true, clock: '18:30' });
    // Typed in a hurry: no leading zero, spaces, a full-width colon, a dot or no separator at all.
    expect(parseClock(' 9:05 ')).toEqual({ ok: true, clock: '09:05' });
    expect(parseClock('18：30')).toEqual({ ok: true, clock: '18:30' });
    expect(parseClock('18.30')).toEqual({ ok: true, clock: '18:30' });
    expect(parseClock('1830')).toEqual({ ok: true, clock: '18:30' });
    expect(parseClock('0:00')).toEqual({ ok: true, clock: '00:00' });
    for (const bad of ['', '18', '24:00', '18:60', '18:3', '18300', '晚上六点']) {
      expect(parseClock(bad)).toEqual({ ok: false, problem: '开始时间按 18:30 这样填' });
    }
    expect(atClock('2026-10-19', '18:30').getTime()).toBe(new Date(2026, 9, 19, 18, 30).getTime());
    expect(Number.isNaN(atClock('2026-10-19', 'nope').getTime())).toBe(true);
    expect(Number.isNaN(atClock('nope', '18:30').getTime())).toBe(true);
  });

  it('guards against non-finite and out-of-range offsets without throwing RangeError', () => {
    expect(addDays('2026-10-19', 1e15)).toBe('');
    expect(addDays('2026-10-19', -1e15)).toBe('');
    expect(addDays('2026-10-19', Number.NaN)).toBe('');
    expect(addDays('2026-10-19', Number.POSITIVE_INFINITY)).toBe('');
    expect(toISODate(new Date(Number.NaN))).toBe('');
  });

  it('matches UTC calendar arithmetic across leap years, century boundaries, and rollovers', () => {
    const DAY_MS = 24 * 60 * 60 * 1000;
    const baseMs = Date.UTC(2023, 0, 1);
    for (let i = 0; i < 1500; i += 7) {
      const iso = new Date(baseMs + i * DAY_MS).toISOString().slice(0, 10);
      const nextIso = new Date(baseMs + (i + 37) * DAY_MS).toISOString().slice(0, 10);
      expect(addDays(iso, 37)).toBe(nextIso);
      expect(daysBetween(iso, nextIso)).toBe(37);
      const utcDay = ((new Date(baseMs + i * DAY_MS).getUTCDay() + 6) % 7) + 1;
      expect(weekday(iso)).toBe(utcDay);
    }
    // Century non-leap (1900, 2100) vs 400-year leap (2000) and invalid day rollover (2026-02-30).
    expect(addDays('1900-02-28', 1)).toBe('1900-03-01');
    expect(addDays('2000-02-28', 1)).toBe('2000-02-29');
    expect(addDays('2000-02-29', 1)).toBe('2000-03-01');
    expect(addDays('2100-02-28', 1)).toBe('2100-03-01');
    expect(addDays('2026-02-30', 0)).toBe('2026-03-02');
    expect(daysBetween('1969-12-31', '1970-01-01')).toBe(1);
    expect(weekday('1969-12-31')).toBe(3); // Wednesday
  });
});
