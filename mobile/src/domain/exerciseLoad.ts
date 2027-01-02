import { compareISODate, type ISODate } from './dates';
import { exerciseIn } from './templates';

/**
 * 动作负荷: what the athlete has actually lifted, exercise by exercise. Every set logged in a workout carries a load
 * (kg), reps and a set number, so one exercise read across days gives three lines — the heaviest set, the day's reps
 * and the day's sets — which is what `app/exerciseLoad.tsx` draws over a chosen stretch of days. A jump measured over
 * a height or a distance adds two more lines, in cm (domain/measures.ts): the highest and the farthest of the day.
 */

/**
 * One logged set with the day it was done on and the plan it came from (for the exercise's name), plus the height /
 * distance it was done over in cm — null when the item involves neither, which is the default.
 */
export type ExerciseSetRow = {
  date: ISODate;
  templateCode: string;
  code: string;
  reps: number;
  loadKg: number | null;
  heightCm?: number | null;
  distanceCm?: number | null;
};

/** One exercise on one day: its heaviest set (null when every set was bodyweight), the day's reps and its sets. */
export type ExerciseDay = {
  date: ISODate;
  loadKg: number | null;
  reps: number;
  sets: number;
  /** Highest set of the day, cm; null when the item was not measured over a height. */
  heightCm?: number | null;
  /** Farthest set of the day, cm; null when the item was not measured over a distance. */
  distanceCm?: number | null;
};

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
  /** Highest set ever logged for it, cm; null when no set carried a height. */
  heightCm?: number | null;
  /** Farthest set ever logged for it, cm; null when no set carried a distance. */
  distanceCm?: number | null;
};

/** The bigger of two readings, either of which may still be missing. */
function best(a: number | null | undefined, b: number | null | undefined): number | null {
  if (a == null) return b ?? null;
  if (b == null) return a;
  return b > a ? b : a;
}

/** The height / distance keys, leaving out whichever the exercise was not measured over. */
function measured(heightCm: number | null, distanceCm: number | null): { heightCm?: number; distanceCm?: number } {
  return { ...(heightCm != null ? { heightCm } : {}), ...(distanceCm != null ? { distanceCm } : {}) };
}

/** The exercise's name as the plan calls it, falling back to the library and then to the code itself. */
export function exerciseName(templateCode: string, code: string): string {
  return exerciseIn(templateCode, code)?.name ?? code;
}

/**
 * Every exercise the athlete has ever logged, most recently used first: the whole training history in one list, with
 * the days, sets, reps and heaviest set it adds up to.
 */
export function exerciseUses(rows: ExerciseSetRow[]): ExerciseUse[] {
  const byCode = new Map<
    string,
    { name: string; dates: Set<ISODate>; sets: number; reps: number; loadKg: number | null; heightCm: number | null; distanceCm: number | null }
  >();
  for (const r of rows) {
    let u = byCode.get(r.code);
    if (!u) {
      u = { name: exerciseName(r.templateCode, r.code), dates: new Set(), sets: 0, reps: 0, loadKg: null, heightCm: null, distanceCm: null };
      byCode.set(r.code, u);
    }
    u.dates.add(r.date);
    u.sets += 1;
    u.reps += r.reps;
    if (r.loadKg != null && (u.loadKg == null || r.loadKg > u.loadKg)) u.loadKg = r.loadKg;
    u.heightCm = best(u.heightCm, r.heightCm);
    u.distanceCm = best(u.distanceCm, r.distanceCm);
  }
  return [...byCode.entries()]
    .map(([code, u]) => {
      const ds = [...u.dates].sort(compareISODate);
      return {
        code,
        name: u.name,
        days: ds.length,
        sets: u.sets,
        reps: u.reps,
        firstDate: ds[0],
        lastDate: ds[ds.length - 1],
        loadKg: u.loadKg,
        ...measured(u.heightCm, u.distanceCm),
      };
    })
    .sort((a, b) => (a.lastDate === b.lastDate ? (a.code < b.code ? -1 : 1) : a.lastDate < b.lastDate ? 1 : -1));
}

/** One exercise's days inside `from`…`to`, oldest first; days it was not trained on are simply absent. */
export function exerciseSeries(rows: ExerciseSetRow[], code: string, from: ISODate, to: ISODate): ExerciseDay[] {
  const byDate = new Map<ISODate, { date: ISODate; loadKg: number | null; reps: number; sets: number; heightCm: number | null; distanceCm: number | null }>();
  for (const r of rows) {
    if (r.code !== code || r.date < from || r.date > to) continue;
    const day = byDate.get(r.date) ?? { date: r.date, loadKg: null, reps: 0, sets: 0, heightCm: null, distanceCm: null };
    day.reps += r.reps;
    day.sets += 1;
    if (r.loadKg != null && (day.loadKg == null || r.loadKg > day.loadKg)) day.loadKg = r.loadKg;
    day.heightCm = best(day.heightCm, r.heightCm);
    day.distanceCm = best(day.distanceCm, r.distanceCm);
    byDate.set(r.date, day);
  }
  return [...byDate.values()]
    .map((d) => ({ date: d.date, loadKg: d.loadKg, reps: d.reps, sets: d.sets, ...measured(d.heightCm, d.distanceCm) }))
    .sort((a, b) => compareISODate(a.date, b.date));
}

export type ExerciseTotals = {
  sessions: number;
  sets: number;
  reps: number;
  maxLoadKg: number | null;
  volumeKg: number;
  /** Highest set inside the range, cm; absent when nothing was measured over a height. */
  maxHeightCm?: number;
  /** Farthest set inside the range, cm; absent when nothing was measured over a distance. */
  maxDistanceCm?: number;
};

/** What one exercise adds up to inside `from`…`to`: days trained, sets, reps, heaviest set and lifted volume. */
export function exerciseTotals(rows: ExerciseSetRow[], code: string, from: ISODate, to: ISODate): ExerciseTotals {
  const days = new Set<ISODate>();
  let sets = 0;
  let reps = 0;
  let maxLoadKg: number | null = null;
  let volumeKg = 0;
  let maxHeightCm: number | null = null;
  let maxDistanceCm: number | null = null;
  for (const r of rows) {
    if (r.code !== code || r.date < from || r.date > to) continue;
    days.add(r.date);
    sets += 1;
    reps += r.reps;
    if (r.loadKg != null) {
      if (maxLoadKg == null || r.loadKg > maxLoadKg) maxLoadKg = r.loadKg;
      volumeKg += r.reps * r.loadKg;
    }
    maxHeightCm = best(maxHeightCm, r.heightCm);
    maxDistanceCm = best(maxDistanceCm, r.distanceCm);
  }
  return {
    sessions: days.size,
    sets,
    reps,
    maxLoadKg,
    volumeKg: Math.round(volumeKg),
    ...(maxHeightCm != null ? { maxHeightCm } : {}),
    ...(maxDistanceCm != null ? { maxDistanceCm } : {}),
  };
}

/** The earliest day anything was logged, or null without sets: the start of 「全部」. */
export function firstExerciseDate(rows: ExerciseSetRow[]): ISODate | null {
  return rows.reduce<ISODate | null>((min, r) => (min == null || r.date < min ? r.date : min), null);
}
