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
 * Every session load the athlete has: one entry per session, so a day of two sessions has two entries and its daily
 * load is their sum (domain/load.ts loadOn / loadSeries). A day is read from one place only, in this order:
 *
 * 1. its arranged sessions (day_session), each with its own RPE and minutes;
 * 2. its workout's own RPE and minutes, for a day trained as the plan's single session;
 * 3. a hand-logged day (daily_load), for a day with no workout at all.
 */
export async function listSessionLoads(db: SQLiteDatabase, athleteId: number): Promise<{ date: ISODate; rpe: number; minutes: number }[]> {
  const [sessions, workouts, manual] = await Promise.all([
    db.getAllAsync<{ date: string; rpe: number; minutes: number }>(
      'SELECT date, rpe, minutes FROM day_session WHERE athlete_id = ? AND rpe IS NOT NULL AND minutes IS NOT NULL ORDER BY date, position, id',
      athleteId,
    ),
    db.getAllAsync<{ started_at: string; rpe: number; minutes: number }>(
      `SELECT w.started_at, w.session_rpe AS rpe, w.duration_min AS minutes FROM workout w JOIN plan p ON p.id = w.plan_id
        WHERE p.athlete_id = ? AND w.session_rpe IS NOT NULL AND w.duration_min IS NOT NULL`,
      athleteId,
    ),
    db.getAllAsync<{ date: string; rpe: number; minutes: number }>('SELECT date, rpe, minutes FROM daily_load WHERE athlete_id = ?', athleteId),
  ]);

  const out: { date: ISODate; rpe: number; minutes: number }[] = [];
  const days = new Set<ISODate>();
  for (const s of sessions) {
    out.push({ date: s.date, rpe: s.rpe, minutes: s.minutes });
    days.add(s.date);
  }
  for (const w of workouts) {
    const date = toISODate(new Date(w.started_at));
    if (days.has(date)) continue;
    days.add(date);
    out.push({ date, rpe: w.rpe, minutes: w.minutes });
  }
  for (const m of manual) {
    if (days.has(m.date)) continue;
    days.add(m.date);
    out.push({ date: m.date, rpe: m.rpe, minutes: m.minutes });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Saves one arranged session's own session RPE and minutes. A day that keeps loads per session drops the day-level
 * load it may have had (on its workout or in daily_load), so nothing is counted twice.
 */
export async function saveSessionLoad(
  db: SQLiteDatabase,
  athleteId: number,
  sessionId: number,
  v: { rpe: number | null; minutes: number | null },
): Promise<void> {
  await withWriteTx(db, async () => {
    const row = await db.getFirstAsync<{ date: string }>('SELECT date FROM day_session WHERE id = ? AND athlete_id = ?', sessionId, athleteId);
    if (!row) return;
    await db.runAsync('UPDATE day_session SET rpe = ?, minutes = ? WHERE id = ? AND athlete_id = ?', v.rpe, v.minutes, sessionId, athleteId);
    if (v.rpe == null || v.minutes == null) return;
    await db.runAsync('DELETE FROM daily_load WHERE athlete_id = ? AND date = ?', athleteId, row.date);
    await db.runAsync(
      'UPDATE workout SET session_rpe = NULL, duration_min = NULL WHERE id IN (SELECT w.id FROM workout w JOIN plan p ON p.id = w.plan_id WHERE p.athlete_id = ? AND w.date = ?)',
      athleteId,
      row.date,
    );
  });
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
): Promise<
  {
    date: ISODate;
    template_code: string;
    exercise_code: string;
    reps: number;
    load_kg: number | null;
    height_cm: number | null;
    distance_cm: number | null;
  }[]
> {
  return db.getAllAsync(
    `SELECT w.date, p.template_code, l.exercise_code, l.reps, l.load_kg, l.height_cm, l.distance_cm
     FROM set_log l JOIN workout w ON w.id = l.workout_id JOIN plan p ON p.id = w.plan_id
     WHERE p.athlete_id = ?
     ORDER BY w.date, l.set_no, l.id`,
    athleteId,
  );
}
