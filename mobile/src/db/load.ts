import type { SQLiteDatabase } from 'expo-sqlite';

import { toISODate, type ISODate } from '@/domain/dates';
import { clockMinutes, workoutMinutes } from '@/domain/load';
import { METRICS } from '@/domain/metrics';

import { withWriteTx } from './lock';

/**
 * CMJ sessions for readiness, each read as the mean of its best 3 jumps (all of them when fewer): the mean picks
 * up fatigue better than the best jump (Claudino 2017 meta-analysis). `best` keeps the field readiness reads.
 */
export async function listCmjMeans(db: SQLiteDatabase, athleteId: number): Promise<{ session_id: string; started_at: string; best: number }[]> {
  return db.getAllAsync(
    `WITH filtered AS (
       SELECT id, started_at
       FROM test_session
       WHERE athlete_id = ? AND metric_code = 'cmj'
     ),
     ranked AS (
       SELECT f.id AS session_id, f.started_at, t.value,
              ROW_NUMBER() OVER (PARTITION BY t.session_id ORDER BY t.value DESC) AS rank
       FROM filtered f
       JOIN trial t ON t.session_id = f.id
     )
     SELECT session_id, started_at, AVG(value) AS best
     FROM ranked
     WHERE rank <= 3
     GROUP BY session_id
     ORDER BY started_at`,
    athleteId,
  );
}

/** CMJ sessions with a jump marked on video (it has a flight time); the rest were typed in. */
export async function listVideoCmjSessions(db: SQLiteDatabase, athleteId: number): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ id: string }>(
    `SELECT DISTINCT s.id FROM test_session s JOIN trial t ON t.session_id = s.id
     WHERE s.athlete_id = ? AND s.metric_code = 'cmj' AND t.flight_ms IS NOT NULL`,
    athleteId,
  );
  return new Set(rows.map((r) => r.id));
}

/**
 * The days given a session RPE and minutes: a workout's own (typed on the workout, or on the finish card) and the
 * days logged by hand in 登记每日负荷 (daily_load) that have no workout load. One entry per day, a workout's load
 * winning over a hand-logged one for the same date.
 */
export async function listSessionLoads(db: SQLiteDatabase, athleteId: number): Promise<{ date: ISODate; rpe: number; minutes: number }[]> {
  const rows = await db.getAllAsync<{ date: string | null; started_at: string | null; rpe: number; minutes: number }>(
    `SELECT NULL AS date, w.started_at, w.session_rpe AS rpe, w.duration_min AS minutes
       FROM workout w JOIN plan p ON p.id = w.plan_id
      WHERE p.athlete_id = ? AND w.session_rpe IS NOT NULL AND w.duration_min IS NOT NULL
     UNION ALL
     SELECT d.date, NULL AS started_at, d.rpe, d.minutes FROM daily_load d WHERE d.athlete_id = ?
     ORDER BY 2, 1`,
    athleteId,
    athleteId,
  );
  const byDate = new Map<ISODate, { date: ISODate; rpe: number; minutes: number }>();
  // Workouts first, so a workout's own load wins over a hand-logged row for the same day.
  for (const r of rows.filter((row) => row.started_at != null)) {
    const date = toISODate(new Date(r.started_at!));
    if (!byDate.has(date)) byDate.set(date, { date, rpe: r.rpe, minutes: r.minutes });
  }
  for (const r of rows.filter((row) => row.date != null)) {
    if (!byDate.has(r.date as ISODate)) byDate.set(r.date as ISODate, { date: r.date as ISODate, rpe: r.rpe, minutes: r.minutes });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * The day's own load as it stands, with the workout's clock as a hint for the minutes when the day has a workout but
 * no load yet. Nulls mean nothing has been logged for the day.
 */
export async function dailyLoadOf(db: SQLiteDatabase, athleteId: number, date: ISODate): Promise<{ rpe: number | null; minutes: number | null; hint: number | null }> {
  const workout = await db.getFirstAsync<{ session_rpe: number | null; duration_min: number | null; started_at: string; finished_at: string | null; start_time: string | null }>(
    `SELECT w.session_rpe, w.duration_min, w.started_at, w.finished_at, w.start_time
       FROM workout w JOIN plan p ON p.id = w.plan_id
      WHERE p.athlete_id = ? AND w.date = ? ORDER BY w.id DESC`,
    athleteId,
    date,
  );
  const logged = await db.getFirstAsync<{ rpe: number; minutes: number }>('SELECT rpe, minutes FROM daily_load WHERE athlete_id = ? AND date = ?', athleteId, date);
  const rpe = workout?.session_rpe ?? logged?.rpe ?? null;
  const minutes = workout?.duration_min ?? logged?.minutes ?? null;
  const hint = workout ? (workout.start_time ? clockMinutes(date, workout.start_time, workout.finished_at) : workoutMinutes(workout.started_at, workout.finished_at)) : null;
  return { rpe, minutes, hint };
}

/**
 * Saves one day's load: onto the day's workout when it has one (so the workout's own card and this screen agree), else
 * into daily_load. Nulls clear the day. A day with a workout keeps its load on the workout row only.
 */
export async function saveDailyLoad(db: SQLiteDatabase, athleteId: number, date: ISODate, v: { rpe: number | null; minutes: number | null }): Promise<void> {
  await withWriteTx(db, async () => {
    const workout = await db.getFirstAsync<{ id: number }>(
      'SELECT w.id FROM workout w JOIN plan p ON p.id = w.plan_id WHERE p.athlete_id = ? AND w.date = ? ORDER BY w.id DESC',
      athleteId,
      date,
    );
    await db.runAsync('DELETE FROM daily_load WHERE athlete_id = ? AND date = ?', athleteId, date);
    if (workout) {
      await db.runAsync('UPDATE workout SET session_rpe = ?, duration_min = ? WHERE id = ?', v.rpe, v.minutes, workout.id);
      return;
    }
    if (v.rpe == null || v.minutes == null) return;
    await db.runAsync('INSERT INTO daily_load (athlete_id, date, rpe, minutes) VALUES (?, ?, ?, ?)', athleteId, date, v.rpe, v.minutes);
  });
}

const JUMP_CODES = METRICS.filter((m) => m.category === 'jump').map((m) => m.code);

/** Jump-test attempts per local day, one ground contact each. */
export async function listTestJumpDays(db: SQLiteDatabase, athleteId: number): Promise<{ date: ISODate; jumps: number }[]> {
  const rows = await db.getAllAsync<{ started_at: string; n: number }>(
    `SELECT s.started_at, COUNT(t.id) AS n FROM test_session s JOIN trial t ON t.session_id = s.id
     WHERE s.athlete_id = ? AND s.metric_code IN (${JUMP_CODES.map(() => '?').join(', ')}) GROUP BY s.id ORDER BY s.started_at`,
    athleteId,
    ...JUMP_CODES,
  );
  const byDay = new Map<ISODate, number>();
  for (const r of rows) {
    const d = toISODate(new Date(r.started_at));
    byDay.set(d, (byDay.get(d) ?? 0) + r.n);
  }
  return [...byDay].map(([date, jumps]) => ({ date, jumps }));
}

/** Every logged set with the plan template it belongs to, for counting jumps across plans. */
export async function listLoggedSets(db: SQLiteDatabase, athleteId: number): Promise<{ started_at: string; template_code: string; exercise_code: string; reps: number }[]> {
  return db.getAllAsync(
    `SELECT w.started_at, p.template_code, l.exercise_code, l.reps FROM set_log l JOIN workout w ON w.id = l.workout_id JOIN plan p ON p.id = w.plan_id
     WHERE p.athlete_id = ? ORDER BY w.started_at`,
    athleteId,
  );
}

/**
 * Every set the athlete has logged, with its day, plan template, load and reps: the raw numbers behind 动作负荷
 * (domain/exerciseLoad.ts), which reads one exercise's weight, reps and sets across days.
 */
export async function listExerciseSets(
  db: SQLiteDatabase,
  athleteId: number,
): Promise<{ date: ISODate; template_code: string; exercise_code: string; reps: number; load_kg: number | null }[]> {
  return db.getAllAsync(
    `SELECT w.date, p.template_code, l.exercise_code, l.reps, l.load_kg
     FROM set_log l JOIN workout w ON w.id = l.workout_id JOIN plan p ON p.id = w.plan_id
     WHERE p.athlete_id = ?
     ORDER BY w.date, l.set_no, l.id`,
    athleteId,
  );
}
