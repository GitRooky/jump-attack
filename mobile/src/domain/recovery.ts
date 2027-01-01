import { mean, sd } from './assess';
import { addDays, dateToDayNum, type ISODate } from './dates';

import { decimal, localized, tr } from '@/i18n';

/**
 * What the app asks for every morning: how long the athlete slept, and the sleep score their watch and phone give that
 * night (0–100, no unit). Missing values are null. The log used to hold HRV, resting heart rate and breathing rate too;
 * those are no longer asked for, and their old records stay in the history (domain/metrics.ts RETIRED_RECOVERY_METRICS).
 */
export type RecoveryDay = { date: ISODate; sleep: number | null; sleepScore: number | null };

export const RECOVERY_CODES = { sleep: 'rec_sleep', sleepScore: 'rec_sleep_score' } as const;
export type RecoveryKey = keyof typeof RECOVERY_CODES;

/** Days of history a baseline is built from, and the fewest that make it meaningful. */
export const BASELINE_DAYS = 7;
export const MIN_BASELINE_DAYS = 3;
/** Less sleep than this is flagged. */
export const SHORT_SLEEP_H = 6;
/** A score under this is flagged on its own, before there is a week of history to compare with. */
export const LOW_SLEEP_SCORE = 60;
/**
 * Sleep comes first: a night this short, or a score this low, makes the day a poor one on its own (not just a softer
 * one), so the session is cut back rather than only noted.
 */
export const VERY_SHORT_SLEEP_H = 5;
export const VERY_LOW_SLEEP_SCORE = 50;
/** Short nights among this many (last night included) that make a sleep debt: {@link SLEEP_DEBT_NIGHTS} of them. */
export const SLEEP_DEBT_LOOKBACK = 3;
export const SLEEP_DEBT_NIGHTS = 2;

export type Baseline = { mean: number; low: number; high: number; n: number };

/** The normal range from the days before `date`: mean ± 1 SD, at least ±3 % so a very steady week isn't over-sensitive. */
export function baseline(days: RecoveryDay[], key: RecoveryKey, date: ISODate): Baseline | null {
  const from = addDays(date, -BASELINE_DAYS);
  const xs = days.filter((d) => d.date >= from && d.date < date && d[key] != null).map((d) => d[key]!);
  if (xs.length < MIN_BASELINE_DAYS) return null;
  const m = mean(xs);
  const half = Math.max(sd(xs), 0.03 * m);
  return { mean: m, low: m - half, high: m + half, n: xs.length };
}

export type RecoveryStatus = 'good' | 'fair' | 'poor' | 'unknown';

export type RecoveryRead = {
  status: RecoveryStatus;
  /** Why the status is what it is, one line per signal. */
  reasons: string[];
  /** The reasons that are warning signs. */
  warnings: string[];
  sleep: Baseline | null;
  sleepScore: Baseline | null;
  /** Last night's own numbers, as logged; null in either when that one is missing. */
  lastNight: { sleep: number | null; sleepScore: number | null };
  /** How many of the last {@link SLEEP_DEBT_LOOKBACK} nights were short (see {@link shortNight}). */
  debtNights: number;
};

/** A night that counts as short: under {@link SHORT_SLEEP_H} hours, or a sleep score under {@link LOW_SLEEP_SCORE}. */
export function shortNight(d: RecoveryDay | null | undefined): boolean {
  return d != null && ((d.sleep != null && d.sleep < SHORT_SLEEP_H) || (d.sleepScore != null && d.sleepScore < LOW_SLEEP_SCORE));
}

/** Short nights among the last {@link SLEEP_DEBT_LOOKBACK} nights, last night included. */
export function debtNights(days: RecoveryDay[], date: ISODate): number {
  let n = 0;
  for (let i = 0; i < SLEEP_DEBT_LOOKBACK; i++) if (shortNight(days.find((d) => d.date === addDays(date, -i)))) n++;
  return n;
}

/** "6.8–7.9" for hours, "68–82" for the score. */
const rangeText = (b: Baseline, digits: number) => `${decimal(b.low, digits)}–${decimal(b.high, digits)}`;

/**
 * Today's recovery from the two things the daily log holds: last night's sleep hours and its score, each against the
 * week before it. Sleep is read first, because it is the signal the day turns on: a night under
 * {@link SHORT_SLEEP_H} hours, or under its own usual range, is a warning, and so is a score under its range or under
 * {@link LOW_SLEEP_SCORE}. A night under {@link VERY_SHORT_SLEEP_H} hours, or a score under
 * {@link VERY_LOW_SLEEP_SCORE}, is two warnings — a poor day on its own — and so is a sleep debt
 * ({@link SLEEP_DEBT_NIGHTS} short nights among the last {@link SLEEP_DEBT_LOOKBACK}). One warning makes a softer day,
 * two a poor one.
 */
export function readRecovery(days: RecoveryDay[], date: ISODate): RecoveryRead {
  const today = days.find((d) => d.date === date);
  const sleep = baseline(days, 'sleep', date);
  const sleepScore = baseline(days, 'sleepScore', date);
  const reasons: string[] = [];
  const warnings: string[] = [];
  const warn = (r: string) => (reasons.push(r), warnings.push(r));
  let soft = 0;

  if (today?.sleep != null) {
    const hours = decimal(today.sleep, 1);
    if (today.sleep < VERY_SHORT_SLEEP_H) {
      soft += 2;
      warn(tr('昨晚只睡了 {sleep} 小时，少于 {VERY_SHORT_SLEEP_H} 小时', { sleep: hours, VERY_SHORT_SLEEP_H }));
    } else if (today.sleep < SHORT_SLEEP_H) {
      soft++;
      warn(tr('昨晚睡了 {sleep} 小时，少于 {SHORT_SLEEP_H} 小时', { sleep: hours, SHORT_SLEEP_H }));
    } else if (sleep && today.sleep < sleep.low) {
      soft++;
      warn(tr('昨晚睡了 {sleep} 小时，少于你近 7 天的 {range} 小时', { sleep: hours, range: rangeText(sleep, 1) }));
    } else if (sleep) {
      reasons.push(tr('睡眠在你近 7 天的范围内（{range} 小时）', { range: rangeText(sleep, 1) }));
    }
  }
  if (today?.sleepScore != null) {
    const score = Math.round(today.sleepScore);
    if (today.sleepScore < VERY_LOW_SLEEP_SCORE) {
      soft += 2;
      warn(tr('睡眠分数 {score}，低于 {VERY_LOW_SLEEP_SCORE}（很低）', { score, VERY_LOW_SLEEP_SCORE }));
    } else if (today.sleepScore < LOW_SLEEP_SCORE) {
      soft++;
      warn(tr('睡眠分数 {score}，低于 {LOW_SLEEP_SCORE}', { score, LOW_SLEEP_SCORE }));
    } else if (sleepScore && today.sleepScore < sleepScore.low) {
      soft++;
      warn(tr('睡眠分数 {score}，低于你近 7 天的 {range}', { score, range: rangeText(sleepScore, 0) }));
    } else if (sleepScore) {
      reasons.push(tr('睡眠分数在你近 7 天的范围内（{range}）', { range: rangeText(sleepScore, 0) }));
    }
  }
  // Sleep debt: short nights add up, and one long night afterwards does not pay them back on its own.
  const debt = debtNights(days, date);
  if (debt >= SLEEP_DEBT_NIGHTS) {
    soft = Math.max(soft, 2);
    warn(
      tr('最近 {n} 晚有 {k} 晚没睡够（少于 {SHORT_SLEEP_H} 小时或分数低于 {LOW_SLEEP_SCORE}）：睡眠债还没还上', {
        n: SLEEP_DEBT_LOOKBACK,
        k: debt,
        SHORT_SLEEP_H,
        LOW_SLEEP_SCORE,
      }),
    );
  }

  const known = today?.sleep != null || today?.sleepScore != null;
  const status: RecoveryStatus = !known ? 'unknown' : soft >= 2 ? 'poor' : soft === 1 ? 'fair' : 'good';
  return { status, reasons, warnings, sleep, sleepScore, lastNight: { sleep: today?.sleep ?? null, sleepScore: today?.sleepScore ?? null }, debtNights: debt };
}

export type RecoveryIndex = {
  /** Mathematically identical to `readRecovery(days, date).status` without per-day full-history scans. */
  statusOnDay: (dayNum: number) => RecoveryStatus;
};

function lowerBoundInt(xs: Int32Array, target: number): number {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** A series of daily values by day number, giving the low edge of a day's usual range (`baseline`) in O(log n). */
function rangeIndex(points: { day: number; val: number }[]) {
  const sorted = [...points].sort((a, b) => a.day - b.day);
  const days = new Int32Array(sorted.length);
  const vals = new Float64Array(sorted.length);
  for (let i = 0; i < sorted.length; i++) {
    days[i] = sorted[i].day;
    vals[i] = sorted[i].val;
  }
  return (day: number): number | null => {
    const lo = lowerBoundInt(days, day - BASELINE_DAYS);
    const hi = lowerBoundInt(days, day);
    const n = hi - lo;
    if (n < MIN_BASELINE_DAYS) return null;
    let sum = 0;
    for (let i = lo; i < hi; i++) sum += vals[i];
    const m = sum / n;
    let sq = 0;
    for (let i = lo; i < hi; i++) {
      const diff = vals[i] - m;
      sq += diff * diff;
    }
    return m - Math.max(Math.sqrt(sq / (n - 1)), 0.03 * m);
  };
}

/** Pre-indexes the daily log for O(log R) batch status queries (`target.ts poorDays`). */
export function createRecoveryIndex(days: RecoveryDay[]): RecoveryIndex {
  const firstByDay = new Map<number, RecoveryDay>();
  const sleeps: { day: number; val: number }[] = [];
  const scores: { day: number; val: number }[] = [];
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    const day = dateToDayNum(d.date);
    if (!Number.isFinite(day)) continue;
    if (!firstByDay.has(day)) firstByDay.set(day, d);
    if (d.sleep != null) sleeps.push({ day, val: d.sleep });
    if (d.sleepScore != null) scores.push({ day, val: d.sleepScore });
  }
  const sleepLowAt = rangeIndex(sleeps);
  const scoreLowAt = rangeIndex(scores);

  return {
    statusOnDay(dayNum: number): RecoveryStatus {
      const today = firstByDay.get(dayNum);
      if (!today) return 'unknown';
      let soft = 0;
      if (today.sleep != null) {
        const low = sleepLowAt(dayNum);
        if (today.sleep < VERY_SHORT_SLEEP_H) soft += 2;
        else if (today.sleep < SHORT_SLEEP_H || (low != null && today.sleep < low)) soft++;
      }
      if (today.sleepScore != null) {
        const low = scoreLowAt(dayNum);
        if (today.sleepScore < VERY_LOW_SLEEP_SCORE) soft += 2;
        else if (today.sleepScore < LOW_SLEEP_SCORE || (low != null && today.sleepScore < low)) soft++;
      }
      // The same sleep debt readRecovery takes: short nights among the last few, last night included.
      let debt = 0;
      for (let i = 0; i < SLEEP_DEBT_LOOKBACK; i++) if (shortNight(firstByDay.get(dayNum - i))) debt++;
      if (debt >= SLEEP_DEBT_NIGHTS) soft = Math.max(soft, 2);
      const known = today.sleep != null || today.sleepScore != null;
      return !known ? 'unknown' : soft >= 2 ? 'poor' : soft === 1 ? 'fair' : 'good';
    },
  };
}

export const STATUS_TEXT: Record<RecoveryStatus, { label: string; advice: string }> = localized({
  good: { label: '良好', advice: '睡够了，适合高强度训练' },
  fair: { label: '一般', advice: '可以按计划练，今晚优先补觉' },
  poor: { label: '疲劳', advice: '今天的训练会自动减量，今晚早点睡' },
  unknown: { label: '数据不足', advice: '记录几天睡眠后就能判断' },
});
