import { atClock, compareISODate, dateToDayNum, dayNumToDate, type ISODate } from './dates';
import { isJump, type Prescription } from './plan';

import { tr } from '@/i18n';

/**
 * Training load the way trackload (github.com/minglu-prime/trackload) tracks it: a daily load, an acute and a
 * chronic exponentially weighted average, and their ratio (ACWR). Two loads use it: session RPE × minutes for
 * training as a whole, and jump count for the knees.
 *
 * The ratio is read as "this week against what you are used to", nothing more: its link to injury is disputed
 * (Impellizzeri 2020), so the app never calls it an injury risk.
 */

export type DailyLoad = { date: ISODate; load: number };

/** The two loads kept apart: the session (RPE × minutes) and jump contacts for the knees. */
export type LoadKey = 'session' | 'jump';

/** λ = 2 ÷ (N + 1): 7 days acute, 28 days chronic. */
export const ACUTE_LAMBDA = 2 / (7 + 1);
export const CHRONIC_LAMBDA = 2 / (28 + 1);

/** The chronic average needs this many days before it is reliable (trackload's own note). */
export const MIN_LOAD_DAYS = 28;

/** Above this the week counts as a fatigue signal (domain/target.ts). */
export const ACWR_HIGH = 1.5;

/** Within ±10% of usual reads as no change. */
const SAME_PCT = 10;
/** Cap on calendar span (≈137 years) to prevent RangeError/OOM on corrupt historical dates. */
const MAX_LOAD_SPAN_DAYS = 50_000;

/** EWMA_today = load × λ + EWMA_yesterday × (1 − λ); the first day starts at its own load. */
export function ewma(loads: number[], lambda: number): number[] {
  const out = new Array<number>(loads.length);
  const keep = 1 - lambda;
  for (let i = 0; i < loads.length; i++) out[i] = i === 0 ? loads[0] : loads[i] * lambda + out[i - 1] * keep;
  return out;
}

/** One load per day from the first recorded day through `asOf`, zero on days without training. */
function daily(loads: DailyLoad[], asOf: ISODate): number[] {
  const asOfDay = dateToDayNum(asOf);
  if (!Number.isFinite(asOfDay)) return [];
  let firstDay = Infinity;
  for (let i = 0; i < loads.length; i++) {
    const l = loads[i];
    if (!Number.isFinite(l.load)) continue;
    const d = dateToDayNum(l.date);
    if (Number.isFinite(d) && d < firstDay) firstDay = d;
  }
  if (!Number.isFinite(firstDay) || asOfDay < firstDay) return [];
  const span = asOfDay - firstDay + 1;
  if (span > MAX_LOAD_SPAN_DAYS) return [];
  const series = new Array<number>(span).fill(0);
  for (let i = 0; i < loads.length; i++) {
    const l = loads[i];
    if (!Number.isFinite(l.load)) continue;
    const d = dateToDayNum(l.date);
    if (Number.isFinite(d) && d >= firstDay && d <= asOfDay) series[d - firstDay] += l.load;
  }
  return series;
}

/** Single-pass scalar EWMA endpoints for acute ÷ chronic, avoiding intermediate EWMA array allocations. */
function acwrFromSeries(series: number[]): number | null {
  const n = series.length;
  if (n < MIN_LOAD_DAYS) return null;
  let acute = series[0];
  let chronic = series[0];
  const keepA = 1 - ACUTE_LAMBDA;
  const keepC = 1 - CHRONIC_LAMBDA;
  for (let i = 1; i < n; i++) {
    const x = series[i];
    acute = x * ACUTE_LAMBDA + acute * keepA;
    chronic = x * CHRONIC_LAMBDA + chronic * keepC;
  }
  return chronic > 0 ? acute / chronic : null;
}

/** Acute ÷ chronic load on `asOf`; null before {@link MIN_LOAD_DAYS} days of records or with no chronic load. */
export function acwrOn(loads: DailyLoad[], asOf: ISODate): number | null {
  return acwrFromSeries(daily(loads, asOf));
}

export type LoadIndex = {
  /** Whether ACWR on `dayNum` exceeds {@link ACWR_HIGH} (O(1) lookup from a single O(T) forward pass). */
  isHighOnDay: (dayNum: number) => boolean;
};

/** Pre-computes daily ACWR high flags in one O(T) forward EWMA pass up through `maxAsOfDay`. */
export function createLoadIndex(loads: DailyLoad[], maxAsOfDay: number): LoadIndex {
  const none: LoadIndex = { isHighOnDay: () => false };
  if (!Number.isFinite(maxAsOfDay) || loads.length === 0) return none;
  let firstDay = Infinity;
  for (let i = 0; i < loads.length; i++) {
    const l = loads[i];
    if (!Number.isFinite(l.load)) continue;
    const d = dateToDayNum(l.date);
    if (Number.isFinite(d) && d < firstDay) firstDay = d;
  }
  if (!Number.isFinite(firstDay) || maxAsOfDay < firstDay) return none;
  const span = maxAsOfDay - firstDay + 1;
  if (span < MIN_LOAD_DAYS || span > MAX_LOAD_SPAN_DAYS) return none;
  const series = new Float64Array(span);
  for (let i = 0; i < loads.length; i++) {
    const l = loads[i];
    if (!Number.isFinite(l.load)) continue;
    const d = dateToDayNum(l.date);
    if (Number.isFinite(d) && d >= firstDay && d <= maxAsOfDay) series[d - firstDay] += l.load;
  }
  const high = new Uint8Array(span);
  let acute = series[0];
  let chronic = series[0];
  const keepA = 1 - ACUTE_LAMBDA;
  const keepC = 1 - CHRONIC_LAMBDA;
  for (let i = 1; i < span; i++) {
    const x = series[i];
    acute = x * ACUTE_LAMBDA + acute * keepA;
    chronic = x * CHRONIC_LAMBDA + chronic * keepC;
    if (i + 1 >= MIN_LOAD_DAYS && chronic > 0 && acute / chronic > ACWR_HIGH) high[i] = 1;
  }
  return {
    isHighOnDay(dayNum: number): boolean {
      const idx = dayNum - firstDay;
      return idx >= 0 && idx < span && high[idx] === 1;
    },
  };
}

/** Session RPE (0–10) × minutes, in arbitrary units. */
export function sessionLoad(minutes: number | null, rpe: number | null): number | null {
  return minutes != null && rpe != null ? minutes * rpe : null;
}

/**
 * One day's load out of however many sessions it was made of: a day with two sessions has two entries in `loads`, and
 * its load is their sum (the way the daily series adds them up, see {@link loadSeries}).
 */
export function loadOn(loads: DailyLoad[], date: ISODate): number | null {
  let total = 0;
  let any = false;
  for (const l of loads) {
    if (l.date !== date || !Number.isFinite(l.load)) continue;
    total += l.load;
    any = true;
  }
  return any ? total : null;
}

/** A day's load per session: what 登记每日负荷 shows, and what {@link loadOn} sums into the day. */
export function sessionLoads(sessions: { rpe?: number | null; minutes?: number | null }[]): { rpe: number; minutes: number; load: number }[] {
  const out: { rpe: number; minutes: number; load: number }[] = [];
  for (const s of sessions) {
    const load = sessionLoad(s.minutes ?? null, s.rpe ?? null);
    if (load != null) out.push({ rpe: s.rpe!, minutes: s.minutes!, load });
  }
  return out;
}

export type LoadPoint = {
  date: ISODate;
  /** That day's load: sRPE × minutes. */
  load: number;
  /** 7-day exponentially weighted average. */
  acute: number;
  /** 28-day exponentially weighted average. */
  chronic: number;
  /** acute ÷ chronic, null before {@link MIN_LOAD_DAYS} days of history or with no chronic load. */
  acwr: number | null;
};

/**
 * Day-by-day load with its acute and chronic averages and their ratio, from the first recorded day through `to`, and
 * then the days from `from` on (trackload's method, the same numbers `acwrOn` reads). The averages are always built
 * from the whole history, so a short window still shows the ratio the athlete is actually at.
 */
export function loadSeries(loads: DailyLoad[], from: ISODate, to: ISODate): LoadPoint[] {
  const series = daily(loads, to);
  if (series.length === 0) return [];
  const endDay = dateToDayNum(to);
  const budget = endDay - dateToDayNum(from);
  if (!Number.isFinite(budget) || budget < 0) return [];
  const firstDay = endDay - series.length + 1;
  const acute = ewma(series, ACUTE_LAMBDA);
  const chronic = ewma(series, CHRONIC_LAMBDA);
  const out: LoadPoint[] = [];
  for (let i = Math.max(0, series.length - 1 - budget); i < series.length; i++) {
    out.push({
      date: dayNumToDate(firstDay + i),
      load: series[i],
      acute: acute[i],
      chronic: chronic[i],
      acwr: i + 1 >= MIN_LOAD_DAYS && chronic[i] > 0 ? acute[i] / chronic[i] : null,
    });
  }
  return out;
}

/** A week of Foster's monotony: the seven days ending on the day given, rest days counted as zero. */
export const WEEK_DAYS = 7;

/**
 * Foster's own line for a monotonous week: the mean daily load ÷ its SD above this says the week was much the same
 * every day (Foster 1998). An empirical line, not a prediction of anything.
 */
export const MONOTONY_HIGH = 2;

export type WeekLoad = {
  /** The window: `days` days ending on `to`, both ends included. */
  from: ISODate;
  to: ISODate;
  days: number;
  /** Sum of the window's daily loads. */
  total: number;
  /** Days of the window that had a load above zero. */
  daysWithLoad: number;
  /** The window's daily mean (its total ÷ `days`, rest days counted). */
  mean: number;
  /** Population SD of the daily loads (÷ `days`). */
  sd: number;
  /** mean ÷ SD — Foster's monotony (Foster 1998); null when every day was the same (SD 0). */
  monotony: number | null;
  /** total × monotony — Foster's strain; null with the monotony. */
  strain: number | null;
};

/**
 * One week of a daily load: its total, mean and SD, and Foster's monotony (mean ÷ SD) and strain (total × monotony)
 * over the `days` days ending on `end`, zero-filled like the EWMA series. Null when nothing was logged in the window
 * or the dates do not parse.
 */
export function weekLoad(loads: DailyLoad[], end: ISODate, days = WEEK_DAYS): WeekLoad | null {
  const endDay = dateToDayNum(end);
  if (!Number.isFinite(endDay) || !Number.isInteger(days) || days < 1) return null;
  const fromDay = endDay - days + 1;
  const series = new Array<number>(days).fill(0);
  for (const l of loads) {
    if (!Number.isFinite(l.load)) continue;
    const d = dateToDayNum(l.date);
    if (!Number.isFinite(d) || d < fromDay || d > endDay) continue;
    series[d - fromDay] += l.load;
  }
  const total = series.reduce((a, b) => a + b, 0);
  if (!(total > 0)) return null;
  const mean = total / days;
  const sd = Math.sqrt(series.reduce((a, x) => a + (x - mean) ** 2, 0) / days);
  const monotony = sd > 0 ? mean / sd : null;
  return {
    from: dayNumToDate(fromDay),
    to: dayNumToDate(endDay),
    days,
    total,
    daysWithLoad: series.filter((x) => x > 0).length,
    mean,
    sd,
    monotony,
    strain: monotony != null ? total * monotony : null,
  };
}

export type RpeCoverage = {
  from: ISODate;
  to: ISODate;
  days: number;
  /** Days of the window with an sRPE entry (RPE and minutes) logged. */
  logged: number;
  /** Days of the window with nothing logged, oldest first. */
  missing: ISODate[];
};

/**
 * How much of a week has a session RPE logged, and which days are missing: the `days` days ending on `end`, the same
 * window the monotony reads. A day counts as logged when it has an entry (`daily_load`, a day's session or a workout,
 * see db/load.ts listSessionLoads), so an RPE of 0 still counts.
 */
export function rpeCoverage(loads: DailyLoad[], end: ISODate, days = WEEK_DAYS): RpeCoverage {
  const endDay = dateToDayNum(end);
  if (!Number.isFinite(endDay) || !Number.isInteger(days) || days < 1) return { from: '', to: '', days: 0, logged: 0, missing: [] };
  const fromDay = endDay - days + 1;
  const logged = new Set<number>();
  for (const l of loads) {
    if (!Number.isFinite(l.load)) continue;
    const d = dateToDayNum(l.date);
    if (Number.isFinite(d) && d >= fromDay && d <= endDay) logged.add(d);
  }
  const missing: ISODate[] = [];
  for (let d = fromDay; d <= endDay; d++) if (!logged.has(d)) missing.push(dayNumToDate(d));
  return { from: dayNumToDate(fromDay), to: dayNumToDate(endDay), days, logged: days - missing.length, missing };
}

/** Longer than this between start and finish means the workout was closed later, not trained that long. */
const MAX_MINUTES = 240;

/** Whole minutes from start to finish, or null when unfinished or not believable. */
export function workoutMinutes(startedAt: string, finishedAt: string | null): number | null {
  if (!finishedAt) return null;
  const m = Math.round((Date.parse(finishedAt) - Date.parse(startedAt)) / 60000);
  return m >= 1 && m <= MAX_MINUTES ? m : null;
}

/**
 * The same minutes measured from the start time the athlete typed (dates.atClock) instead of the moment the app
 * was opened: a session started late, or logged afterwards, still counts the time actually trained. Null without a
 * start time, a finish, or a believable span.
 */
export function clockMinutes(date: ISODate, clock: string, finishedAt: string | null): number | null {
  if (!finishedAt) return null;
  const start = atClock(date, clock).getTime();
  if (!Number.isFinite(start)) return null;
  const m = Math.round((Date.parse(finishedAt) - start) / 60000);
  return m >= 1 && m <= MAX_MINUTES ? m : null;
}

const change = (pct: number) => (Math.abs(pct) < SAME_PCT ? tr('差不多') : `${pct > 0 ? tr('高') : tr('低')} ${Math.abs(pct)}%`);

/**
 * One line on a load: against what the athlete is used to once there are 28 days, else the last 7 days against the
 * 7 before. Null with nothing recorded.
 */
export function loadNote(name: string, loads: DailyLoad[], asOf: ISODate): { text: string; high: boolean } | null {
  const series = daily(loads, asOf);
  if (series.length === 0) return null;
  const ratio = acwrFromSeries(series);
  if (ratio != null) {
    const pct = Math.round((ratio - 1) * 100);
    return { text: tr('{name}：这周{p}', { name, p: Math.abs(pct) < SAME_PCT ? tr('和你习惯的差不多') : tr('比你习惯的{pct}', { pct: change(pct) }) }), high: ratio > ACWR_HIGH };
  }
  const sum = (from: number, to: number) => {
    let s = 0;
    const start = Math.max(0, series.length - to);
    const end = series.length - from;
    for (let i = start; i < end; i++) s += series[i];
    return s;
  };
  const week = sum(0, 7);
  const before = sum(7, 14);
  if (before === 0 || series.length < 14) return { text: tr('{name}：记满 {MIN_LOAD_DAYS} 天后，再和你习惯的负荷比', { name, MIN_LOAD_DAYS }), high: false };
  return { text: tr('{name}：最近 7 天比之前 7 天{week}', { name, week: change(Math.round((week / before - 1) * 100)) }), high: false };
}

/** A logged set with the exercise it was prescribed as (undefined when no template has that code any more). */
export type JumpSet = { date: ISODate; reps: number; exercise: Prescription | undefined };

/** Ground contacts per day, the knees' load: ticked jump sets (single-leg ones twice) plus jump-test attempts. */
export function jumpLoads(sets: JumpSet[], tests: { date: ISODate; jumps: number }[]): DailyLoad[] {
  const byDay = new Map<ISODate, number>();
  const add = (date: ISODate, n: number) => byDay.set(date, (byDay.get(date) ?? 0) + n);
  for (const s of sets) if (s.exercise && isJump(s.exercise)) add(s.date, s.exercise.perSide ? s.reps * 2 : s.reps);
  for (const t of tests) add(t.date, t.jumps);
  return [...byDay].sort((a, b) => compareISODate(a[0], b[0])).map(([date, load]) => ({ date, load }));
}
