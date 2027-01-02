import { getLang, tr, type Lang } from '@/i18n';

/** A calendar day as `YYYY-MM-DD`. Training is planned by local day, not by instant. */
export type ISODate = string;

/** Inclusive day-number bounds (days since 1970-01-01) for 4-digit ISO years `0000-01-01` .. `9999-12-31`. */
const MIN_ISO_DAY = -719528;
const MAX_ISO_DAY = 2932896;

/** Fast ASCII comparator for ISO `YYYY-MM-DD` strings, avoiding ICU `localeCompare`. */
export function compareISODate(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Howard Hinnant's civil-to-days: whole days since 1970-01-01 (proleptic Gregorian). */
function daysFromCivil(year: number, month: number, day: number): number {
  let y = year;
  let m = month;
  if (m < 1 || m > 12) {
    const q = Math.floor((m - 1) / 12);
    y += q;
    m -= q * 12;
  }
  const yAdj = m <= 2 ? y - 1 : y;
  const era = Math.floor(yAdj / 400);
  const yoe = yAdj - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** Parses `YYYY-MM-DD` into an integer day number since 1970-01-01, or `NaN` if malformed. */
export function dateToDayNum(date: ISODate): number {
  if (date.length === 10 && date.charCodeAt(4) === 45 && date.charCodeAt(7) === 45) {
    const c0 = date.charCodeAt(0) - 48;
    const c1 = date.charCodeAt(1) - 48;
    const c2 = date.charCodeAt(2) - 48;
    const c3 = date.charCodeAt(3) - 48;
    const c5 = date.charCodeAt(5) - 48;
    const c6 = date.charCodeAt(6) - 48;
    const c8 = date.charCodeAt(8) - 48;
    const c9 = date.charCodeAt(9) - 48;
    if (
      (c0 | c1 | c2 | c3 | c5 | c6 | c8 | c9) >= 0 &&
      c0 <= 9 &&
      c1 <= 9 &&
      c2 <= 9 &&
      c3 <= 9 &&
      c5 <= 9 &&
      c6 <= 9 &&
      c8 <= 9 &&
      c9 <= 9
    ) {
      return daysFromCivil(c0 * 1000 + c1 * 100 + c2 * 10 + c3, c5 * 10 + c6, c8 * 10 + c9);
    }
    return NaN;
  }
  const parts = date.split('-');
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return NaN;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return NaN;
  return daysFromCivil(y, m, d);
}

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);
const pad4 = (n: number) => (n < 10 ? `000${n}` : n < 100 ? `00${n}` : n < 1000 ? `0${n}` : `${n}`);

/** Howard Hinnant's days-to-civil: formats a day number since 1970-01-01 as `YYYY-MM-DD`, or `''` if out of bounds. */
export function dayNumToDate(z: number): ISODate {
  if (!Number.isFinite(z)) return '';
  const day = Math.floor(z);
  if (day < MIN_ISO_DAY || day > MAX_ISO_DAY) return '';
  const zz = day + 719468;
  const era = Math.floor(zz / 146097);
  const doe = zz - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  const year = y + (m <= 2 ? 1 : 0);
  if (year < 0 || year > 9999) return '';
  return `${pad4(year)}-${pad2(m)}-${pad2(d)}`;
}

/** The local calendar day of an instant. */
export function toISODate(d: Date): ISODate {
  if (!Number.isFinite(d.getTime())) return '';
  return `${pad4(d.getFullYear())}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * A day out of the three numbers a person types into 年 / 月 / 日 (2026, 11, 8) — the way a record's date is filled in
 * when it is further back than a few taps of 前一天: `''` when they make no real day (2026 年 2 月 30 日) or fall
 * outside a life's worth of a training log.
 */
export function isoOfParts(year: number, month: number, day: number): ISODate {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return '';
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return '';
  // The calendar itself says whether the day exists: the day of 31 April rolls over into May.
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return '';
  return toISODate(d);
}

/** The local day and minute of an instant, e.g. "2026-10-28 18:30": two backups from one day told apart by eye. */
export function toISODateTime(d: Date): string {
  if (!Number.isFinite(d.getTime())) return '';
  return `${toISODate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** The local clock time of an instant, e.g. "18:30": when a training session was started. */
export function toClock(d: Date): string {
  if (!Number.isFinite(d.getTime())) return '';
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/**
 * A typed clock time as "HH:mm": "18:30", and the ways it gets typed in a hurry — "9:05", "18.30", "1830", a
 * full-width colon. Anything else answers `{ ok: false, problem }` rather than a wrong time.
 */
export function parseClock(raw: string): { ok: true; clock: string } | { ok: false; problem: string } {
  const t = raw.trim().replace(/[：.]/g, ':');
  const m = /^(\d{1,2})(?::?(\d{2}))$/.exec(t);
  const h = m ? Number(m[1]) : NaN;
  const min = m ? Number(m[2]) : NaN;
  if (!m || h > 23 || min > 59) return { ok: false, problem: tr('开始时间按 18:30 这样填') };
  return { ok: true, clock: `${pad2(h)}:${pad2(min)}` };
}

/** The local instant of a calendar day at a clock time; an invalid time gives an invalid Date. */
export function atClock(date: ISODate, clock: string): Date {
  const parsed = parseClock(clock);
  if (!parsed.ok || !Number.isFinite(dateToDayNum(date))) return new Date(NaN);
  return new Date(`${date}T${parsed.clock}:00`);
}

export function addDays(date: ISODate, n: number): ISODate {
  if (!Number.isFinite(n)) return '';
  const base = dateToDayNum(date);
  if (!Number.isFinite(base)) return '';
  return dayNumToDate(base + n);
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: ISODate, b: ISODate): number {
  const da = dateToDayNum(a);
  const db = dateToDayNum(b);
  if (!Number.isFinite(da) || !Number.isFinite(db)) return NaN;
  return db - da;
}

/** 1 = Monday … 7 = Sunday. */
export function weekday(date: ISODate): number {
  const z = dateToDayNum(date);
  // 1970-01-01 (z = 0) was Thursday (4).
  return ((((z + 3) % 7) + 7) % 7) + 1;
}

export function mondayOf(date: ISODate): ISODate {
  return addDays(date, 1 - weekday(date));
}

// i18n-ignore: the Chinese column of WEEKDAYS, which the tests read.
export const WEEKDAY_NAMES = ['一', '二', '三', '四', '五', '六', '日'];

const WEEKDAYS: Record<Lang, string[]> = {
  zh: WEEKDAY_NAMES,
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
};

/** Short weekday names, Monday first, in the current language. */
export function weekdayNames(): string[] {
  return WEEKDAYS[getLang()];
}

/** e.g. "2026-10-20 周一" — the year always, so a date reads the same from one year to the next. */
export function shortDate(date: ISODate): string {
  const [y, m, d] = date.split('-').map(Number);
  return tr('{y}-{m}-{d} 周{day}', { y, m: pad2(m), d: pad2(d), day: weekdayNames()[weekday(date) - 1] });
}
