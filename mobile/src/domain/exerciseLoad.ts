import { compareISODate, type ISODate } from './dates';
import { exerciseIn } from './templates';

/**
 * 动作负荷: what the athlete has actually lifted, exercise by exercise. Every set logged in a workout carries a load
 * (kg), reps and a set number, so one exercise read across days gives three lines — the heaviest set, the day's reps
 * and the day's sets — which is what `app/exerciseLoad.tsx` draws over a chosen stretch of days.
 */

/** One logged set with the day it was done on and the plan it came from (for the exercise's name). */
export type ExerciseSetRow = { date: ISODate; templateCode: string; code: string; reps: number; loadKg: number | null };

/** One exercise on one day: its heaviest set (null when every set was bodyweight), the day's reps and its sets. */
export type ExerciseDay = { date: ISODate; loadKg: number | null; reps: number; sets: number };

export type ExerciseUse = {
  code: string;
  name: string;
  /** Days it was trained on. */
  days: number;
  sets: number;
  reps: number;
  firstDate: ISODate;
  lastDate: ISODate;
  /** Heaviest set ever logged for it, kg; null when it is bodyweight only. */
  loadKg: number | null;
};

/** The exercise's name as the plan calls it, falling back to the library and then to the code itself. */
export function exerciseName(templateCode: string, code: string): string {
  return exerciseIn(templateCode, code)?.name ?? code;
}

/**
 * Every exercise the athlete has ever logged, most recently used first: the whole training history in one list, with
 * the days, sets, reps and heaviest set it adds up to.
 */
export function exerciseUses(rows: ExerciseSetRow[]): ExerciseUse[] {
  const byCode = new Map<string, { name: string; dates: Set<ISODate>; sets: number; reps: number; loadKg: number | null }>();
  for (const r of rows) {
    let u = byCode.get(r.code);
    if (!u) {
      u = { name: exerciseName(r.templateCode, r.code), dates: new Set(), sets: 0, reps: 0, loadKg: null };
      byCode.set(r.code, u);
    }
    u.dates.add(r.date);
    u.sets += 1;
    u.reps += r.reps;
    if (r.loadKg != null && (u.loadKg == null || r.loadKg > u.loadKg)) u.loadKg = r.loadKg;
  }
  return [...byCode.entries()]
    .map(([code, u]) => {
      const ds = [...u.dates].sort(compareISODate);
      return { code, name: u.name, days: ds.length, sets: u.sets, reps: u.reps, firstDate: ds[0], lastDate: ds[ds.length - 1], loadKg: u.loadKg };
    })
    .sort((a, b) => (a.lastDate === b.lastDate ? (a.code < b.code ? -1 : 1) : a.lastDate < b.lastDate ? 1 : -1));
}

/** One exercise's days inside `from`…`to`, oldest first; days it was not trained on are simply absent. */
export function exerciseSeries(rows: ExerciseSetRow[], code: string, from: ISODate, to: ISODate): ExerciseDay[] {
  const byDate = new Map<ISODate, ExerciseDay>();
  for (const r of rows) {
    if (r.code !== code || r.date < from || r.date > to) continue;
    const day = byDate.get(r.date) ?? { date: r.date, loadKg: null, reps: 0, sets: 0 };
    day.reps += r.reps;
    day.sets += 1;
    if (r.loadKg != null && (day.loadKg == null || r.loadKg > day.loadKg)) day.loadKg = r.loadKg;
    byDate.set(r.date, day);
  }
  return [...byDate.values()].sort((a, b) => compareISODate(a.date, b.date));
}

export type ExerciseTotals = { sessions: number; sets: number; reps: number; maxLoadKg: number | null; volumeKg: number };

/** What one exercise adds up to inside `from`…`to`: days trained, sets, reps, heaviest set and lifted volume. */
export function exerciseTotals(rows: ExerciseSetRow[], code: string, from: ISODate, to: ISODate): ExerciseTotals {
  const days = new Set<ISODate>();
  let sets = 0;
  let reps = 0;
  let maxLoadKg: number | null = null;
  let volumeKg = 0;
  for (const r of rows) {
    if (r.code !== code || r.date < from || r.date > to) continue;
    days.add(r.date);
    sets += 1;
    reps += r.reps;
    if (r.loadKg != null) {
      if (maxLoadKg == null || r.loadKg > maxLoadKg) maxLoadKg = r.loadKg;
      volumeKg += r.reps * r.loadKg;
    }
  }
  return { sessions: days.size, sets, reps, maxLoadKg, volumeKg: Math.round(volumeKg) };
}

/** The earliest day anything was logged, or null without sets: the start of 「全部」. */
export function firstExerciseDate(rows: ExerciseSetRow[]): ISODate | null {
  return rows.reduce<ISODate | null>((min, r) => (min == null || r.date < min ? r.date : min), null);
}
