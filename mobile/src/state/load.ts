import type { SQLiteDatabase } from 'expo-sqlite';

import { listExerciseSets, listLoggedSets, listSessionLoads, listTestJumpDays } from '@/db/load';
import { listRecoveryDays } from '@/db/recovery';
import { addDays, toISODate, type ISODate } from '@/domain/dates';
import type { ExerciseSetRow } from '@/domain/exerciseLoad';
import { jumpLoads, loadSeries, rpeCoverage, sessionLoad, weekLoad, WEEK_DAYS, type DailyLoad, type LoadKey, type LoadPoint, type RpeCoverage, type WeekLoad } from '@/domain/load';
import type { RecoveryDay } from '@/domain/recovery';
import { exerciseIn } from '@/domain/templates';
import { tr } from '@/i18n';

/** A load with its name in the current language; `key` stays put when the language does (the advice rules read it). */
export type NamedLoad = { key: LoadKey; name: string; entries: DailyLoad[] };

/** The two loads trackload's method tracks here: session RPE × minutes, and jumps for the knees. */
export async function loadTrainingLoads(db: SQLiteDatabase, athleteId: number): Promise<NamedLoad[]> {
  const [sessions, sets, tests] = await Promise.all([listSessionLoads(db, athleteId), listLoggedSets(db, athleteId), listTestJumpDays(db, athleteId)]);
  const day = (iso: string) => toISODate(new Date(iso));
  return [
    { key: 'session', name: tr('整体负荷'), entries: sessions.map((s) => ({ date: s.date, load: sessionLoad(s.minutes, s.rpe)! })) },
    { key: 'jump', name: tr('跳跃负荷'), entries: jumpLoads(sets.map((s) => ({ date: day(s.started_at), reps: s.reps, exercise: exerciseIn(s.template_code, s.exercise_code) })), tests) },
  ];
}

/** Every logged set, for the 动作负荷 screen: one exercise's weight, reps, sets and height / distance across days. */
export async function loadExerciseSets(db: SQLiteDatabase, athleteId: number): Promise<ExerciseSetRow[]> {
  const rows = await listExerciseSets(db, athleteId);
  return rows.map((r) => ({
    date: r.date,
    templateCode: r.template_code,
    code: r.exercise_code,
    reps: r.reps,
    loadKg: r.load_kg,
    heightCm: r.height_cm,
    distanceCm: r.distance_cm,
  }));
}

export type LoadCurves = {
  /** Day-by-day session load with its acute and chronic averages and their ratio, over the chosen days. */
  load: LoadPoint[];
  /** The daily log over the same days, gaps and all. */
  sleep: { date: ISODate; sleep: number | null; sleepScore: number | null }[];
  /** Days the chosen range covers, `from` and `to` included. */
  from: ISODate;
  to: ISODate;
  /** 最近 7 天（到 `to` 的前一天）的整节课负荷: total, Foster's monotony and strain; null without a load. */
  week: WeekLoad | null;
  /** The 7 days before that one, read the same way, to compare with. */
  prevWeek: WeekLoad | null;
  /** 最近 7 天（到前一天）的脚触地合计, the knees' load (jump sets and jump-test attempts). */
  contacts: WeekLoad | null;
  /** 最近 7 天（到前一天）里记了 RPE 和时长的天，和缺的那几天. */
  rpe: RpeCoverage;
};

/**
 * The load and sleep curves of a chosen stretch of days, for the 「生成负荷曲线」 screen, and the last complete week
 * (the 7 days ending the day before `to`) read as a week: Foster's monotony and strain, the jump contacts and how
 * many of those days have an RPE logged. The weekly numbers do not move with the range on screen: today is still
 * being trained, so a week ends yesterday.
 */
export async function loadCurves(db: SQLiteDatabase, athleteId: number, from: ISODate, to: ISODate): Promise<LoadCurves> {
  const [named, days] = await Promise.all([loadTrainingLoads(db, athleteId), listRecoveryDays(db, athleteId)]);
  const sessionLoads = named.find((l) => l.key === 'session')?.entries ?? [];
  const jumpEntries = named.find((l) => l.key === 'jump')?.entries ?? [];
  const weekEnd = addDays(to, -1);
  return {
    from,
    to,
    load: loadSeries(sessionLoads, from, to),
    sleep: sleepBetween(days, from, to),
    week: weekLoad(sessionLoads, weekEnd),
    prevWeek: weekLoad(sessionLoads, addDays(weekEnd, -WEEK_DAYS)),
    contacts: weekLoad(jumpEntries, weekEnd),
    rpe: rpeCoverage(sessionLoads, weekEnd),
  };
}

/** One row per day from `from` to `to`, with what the daily log has for it (null when nothing was logged). */
function sleepBetween(days: RecoveryDay[], from: ISODate, to: ISODate): LoadCurves['sleep'] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const out: LoadCurves['sleep'] = [];
  const end = new Date(`${to}T00:00:00`);
  for (let d = new Date(`${from}T00:00:00`); d <= end; d.setDate(d.getDate() + 1)) {
    const date = toISODate(d);
    const day = byDate.get(date);
    out.push({ date, sleep: day?.sleep ?? null, sleepScore: day?.sleepScore ?? null });
  }
  return out;
}
