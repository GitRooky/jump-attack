import type { SQLiteDatabase } from 'expo-sqlite';

import type { Readiness } from '@/domain/assess';
import type { ISODate } from '@/domain/dates';
import { nextSwaps } from '@/domain/floor';
import type { Adjustment, LoggedSet, PlanBlock, PlanSettings, Prescription, WeekMark } from '@/domain/plan';
import { REACH_TESTS, type Reach } from '@/domain/reach';
import { tr } from '@/i18n';

import { safeJsonArray, safeJsonObject } from './json';
import { bumpDirtyRevUnlocked, withWriteLock, withWriteTx } from './lock';

export type Plan = PlanSettings & { id: number; athleteId: number };

export type Workout = {
  id: number;
  planId: number;
  date: ISODate;
  sessionCode: string;
  readiness: Readiness;
  cmjDrop: number | null;
  adjustments: Adjustment[];
  /** The fatigue signals that caused the adjustments; null on workouts saved before reasons were kept. */
  reason: string | null;
  /** When it was started: later than `date` for a session made up or logged afterwards. */
  startedAt: string;
  finishedAt: string | null;
  /** How hard the whole session felt (0–10) and how long it took, once given. */
  sessionRpe?: number;
  durationMin?: number;
  /** The clock time the session started (HH:mm); null keeps the moment the app started it. */
  startTime: string | null;
  /** Touch heights by run-up for this session, in cm; null until any is given. */
  reach: Reach | null;
  /** Planned exercise code → the alternate logged for this workout. */
  swaps: Record<string, string>;
  /** The exercises the athlete picked by hand; null keeps the plan's session. */
  items?: Prescription[] | null;
};

type PlanRow = { id: number; athlete_id: number; template_code: string; start_date: string; weekdays: string; deloads: string; blocks: string; week_marks?: string | null; goal_date?: string | null };
type WorkoutRow = {
  id: number;
  plan_id: number;
  date: string;
  session_code: string;
  readiness: Readiness;
  cmj_drop: number | null;
  adjustments: string;
  reason: string | null;
  started_at: string;
  finished_at: string | null;
  session_rpe?: number | null;
  duration_min?: number | null;
  start_time?: string | null;
  reach?: string | null;
  swaps?: string | null;
  items?: string | null;
};

const toPlan = (r: PlanRow): Plan => ({
  id: r.id,
  athleteId: r.athlete_id,
  templateCode: r.template_code,
  startDate: r.start_date,
  weekdays: safeJsonArray<number>(r.weekdays, 'plan', r.id, 'weekdays'),
  deloads: safeJsonArray<ISODate>(r.deloads, 'plan', r.id, 'deloads'),
  blocks: safeJsonArray<PlanBlock>(r.blocks, 'plan', r.id, 'blocks'),
  weekMarks: safeJsonArray<WeekMark>(r.week_marks ?? '[]', 'plan', r.id, 'week_marks'),
  ...(r.goal_date ? { goalDate: r.goal_date } : {}),
});

/** A bad or older swaps cell is no swap, so a workout still opens. */
function parseSwaps(raw: string | null | undefined, workoutId: number): Record<string, string> {
  if (!raw) return {};
  const v = safeJsonObject(raw, 'workout', workoutId, 'swaps');
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) if (typeof val === 'string') out[k] = val;
  return out;
}

/**
 * The exercises picked by hand. A cell that isn't a list of exercises is no list at all, so the workout falls back
 * to the plan's session rather than to nothing.
 */
function parseItems(raw: string | null | undefined, workoutId: number): Prescription[] | null {
  if (!raw) return null;
  const list = safeJsonArray<Prescription>(raw, 'workout', workoutId, 'items');
  const items = list.filter((p) => p && typeof p.code === 'string' && typeof p.sets === 'number' && typeof p.reps === 'number');
  return items.length ? items : null;
}

/**
 * The session's touch heights. A cell that isn't a set of heights is no record at all, so the session still opens,
 * and anything in it that isn't a number is dropped rather than shown as one.
 */
function parseReach(raw: string | null | undefined, workoutId: number): Reach | null {
  if (!raw) return null;
  const v = safeJsonObject(raw, 'workout', workoutId, 'reach');
  const out: Reach = {};
  for (const t of REACH_TESTS) {
    const n = v[t.key];
    if (typeof n === 'number' && Number.isFinite(n)) out[t.key] = n;
  }
  return Object.keys(out).length ? out : null;
}

const toWorkout = (r: WorkoutRow): Workout => ({
  id: r.id,
  planId: r.plan_id,
  date: r.date,
  sessionCode: r.session_code,
  readiness: r.readiness,
  cmjDrop: r.cmj_drop,
  adjustments: safeJsonArray<Adjustment>(r.adjustments, 'workout', r.id, 'adjustments'),
  reason: r.reason,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  ...(r.session_rpe != null ? { sessionRpe: r.session_rpe } : {}),
  ...(r.duration_min != null ? { durationMin: r.duration_min } : {}),
  startTime: r.start_time ?? null,
  reach: parseReach(r.reach, r.id),
  swaps: parseSwaps(r.swaps, r.id),
  items: parseItems(r.items, r.id),
});

export async function getActivePlan(db: SQLiteDatabase, athleteId: number): Promise<Plan | null> {
  // The goal date lives with the athlete; the plan counts back from it.
  const row = await db.getFirstAsync<PlanRow>(
    'SELECT plan.*, athlete.goal_date FROM plan JOIN athlete ON athlete.id = plan.athlete_id WHERE plan.athlete_id = ? AND plan.ended_at IS NULL ORDER BY plan.id DESC',
    athleteId,
  );
  return row ? toPlan(row) : null;
}

/** Starts a plan, ending the athlete's current one. */
export async function startPlan(db: SQLiteDatabase, athleteId: number, settings: PlanSettings): Promise<number> {
  return withWriteTx(db, async () => {
    await db.runAsync("UPDATE plan SET ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE athlete_id = ? AND ended_at IS NULL", athleteId);
    const r = await db.runAsync(
      'INSERT INTO plan (athlete_id, template_code, start_date, weekdays, blocks) VALUES (?, ?, ?, ?, ?)',
      athleteId,
      settings.templateCode,
      settings.startDate,
      JSON.stringify([...settings.weekdays].sort((a, b) => a - b)),
      JSON.stringify(settings.blocks ?? []),
    );
    return r.lastInsertRowId;
  });
}

/** Inserts a 7-day deload starting on `start`, pushing the rest of the plan back a week. */
export async function insertDeload(db: SQLiteDatabase, plan: Plan, start: ISODate): Promise<void> {
  await withWriteTx(db, async () => {
    const row = await db.getFirstAsync<{ deloads: string }>('SELECT deloads FROM plan WHERE id = ?', plan.id);
    const existing = row ? safeJsonArray<ISODate>(row.deloads, 'plan', plan.id, 'deloads') : (plan.deloads ?? []);
    const deloads = [...new Set([...existing, start])].sort();
    await db.runAsync('UPDATE plan SET deloads = ? WHERE id = ?', JSON.stringify(deloads), plan.id);
  });
}

/** Replaces the exercises the athlete picked for a workout; null puts the plan's session back. */
export async function setWorkoutItems(db: SQLiteDatabase, workoutId: number, items: Prescription[] | null): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync('UPDATE workout SET items = ? WHERE id = ?', items && items.length ? JSON.stringify(items) : null, workoutId);
  });
}

/** Replaces a block plan's blocks, e.g. after a switch or skip-ahead suggestion was accepted or turned down. */
export async function setBlocks(db: SQLiteDatabase, planId: number, blocks: PlanBlock[]): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync('UPDATE plan SET blocks = ? WHERE id = ?', JSON.stringify(blocks), planId);
  });
}

/** Records the athlete's answer for one week (its Monday): deload or not. Answering again replaces it. */
export async function setWeekMark(db: SQLiteDatabase, planId: number, week: ISODate, deload: boolean): Promise<void> {
  await withWriteTx(db, async () => {
    const row = await db.getFirstAsync<{ week_marks: string }>('SELECT week_marks FROM plan WHERE id = ?', planId);
    const existing = row ? safeJsonArray<WeekMark>(row.week_marks, 'plan', planId, 'week_marks') : [];
    const marks = [...existing.filter((m) => m.week !== week), { week, deload }].sort((a, b) => (a.week < b.week ? -1 : a.week > b.week ? 1 : 0));
    await db.runAsync('UPDATE plan SET week_marks = ? WHERE id = ?', JSON.stringify(marks), planId);
  });
}

export async function endPlan(db: SQLiteDatabase, planId: number): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync("UPDATE plan SET ended_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND ended_at IS NULL", planId);
  });
}

export async function listWorkouts(db: SQLiteDatabase, planId: number): Promise<Workout[]> {
  const rows = await db.getAllAsync<WorkoutRow>('SELECT * FROM workout WHERE plan_id = ? ORDER BY date', planId);
  return rows.map(toWorkout);
}

export async function getWorkout(db: SQLiteDatabase, planId: number, date: ISODate): Promise<Workout | null> {
  const row = await db.getFirstAsync<WorkoutRow>('SELECT * FROM workout WHERE plan_id = ? AND date = ?', planId, date);
  return row ? toWorkout(row) : null;
}

export type NewWorkout = Pick<Workout, 'planId' | 'date' | 'sessionCode' | 'readiness' | 'cmjDrop' | 'adjustments'> & { reason?: string | null };

/** Starts the day's workout, or returns the one already started so its readiness stays as first recorded. */
export async function startWorkout(db: SQLiteDatabase, w: NewWorkout): Promise<Workout> {
  return withWriteTx(db, async () => {
    await db.runAsync(
      'INSERT OR IGNORE INTO workout (plan_id, date, session_code, readiness, cmj_drop, adjustments, reason, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      w.planId,
      w.date,
      w.sessionCode,
      w.readiness,
      w.cmjDrop,
      JSON.stringify(w.adjustments),
      w.reason ?? null,
      // The app's clock rather than SQLite's, like the dates the workout is planned on.
      new Date().toISOString(),
    );
    return (await getWorkout(db, w.planId, w.date))!;
  });
}

export async function finishWorkout(db: SQLiteDatabase, workoutId: number): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync("UPDATE workout SET finished_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?", workoutId);
  });
}

/** The session's RPE and minutes, given after training; either can be left out. */
export async function setSessionLoad(db: SQLiteDatabase, workoutId: number, v: { rpe: number | null; minutes: number | null }): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync('UPDATE workout SET session_rpe = ?, duration_min = ? WHERE id = ?', v.rpe, v.minutes, workoutId);
  });
}

/** The clock time the session actually started (HH:mm); null puts the moment the app started it back in charge. */
export async function setWorkoutStartTime(db: SQLiteDatabase, workoutId: number, clock: string | null): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync('UPDATE workout SET start_time = ? WHERE id = ?', clock, workoutId);
  });
}

/** The session's touch heights by run-up, in cm; an empty record clears the column rather than keeping {}. */
export async function setWorkoutReach(db: SQLiteDatabase, workoutId: number, reach: Reach | null): Promise<void> {
  const clean = reach && Object.keys(reach).length ? reach : null;
  await withWriteTx(db, async () => {
    await db.runAsync('UPDATE workout SET reach = ? WHERE id = ?', clean ? JSON.stringify(clean) : null, workoutId);
  });
}

/**
 * Every session that recorded touch heights by run-up, oldest day first: the series 历史 draws (domain/reach.ts).
 * The heights live on the session (不是 test_session), so they are read from the workouts.
 */
export async function listReachDays(db: SQLiteDatabase, athleteId: number): Promise<{ date: ISODate; reach: Reach }[]> {
  const rows = await db.getAllAsync<{ id: number; date: string; reach: string | null }>(
    `SELECT w.id AS id, w.date AS date, w.reach AS reach
     FROM workout w JOIN plan p ON p.id = w.plan_id
     WHERE p.athlete_id = ? AND w.reach IS NOT NULL
     ORDER BY w.date, w.id`,
    athleteId,
  );
  return rows.flatMap((r) => {
    const reach = parseReach(r.reach, r.id);
    return reach ? [{ date: r.date as ISODate, reach }] : [];
  });
}

export async function listSets(db: SQLiteDatabase, workoutId: number): Promise<LoggedSet[]> {
  const rows = await db.getAllAsync<LoggedSet & { trial_id: number | null }>(
    'SELECT exercise_code, set_no, reps, load_kg, rpe, mean_velocity, trial_id, height_cm, distance_cm FROM set_log WHERE workout_id = ? ORDER BY exercise_code, set_no',
    workoutId,
  );
  return rows.map(({ trial_id, ...rest }) => (trial_id != null ? { ...rest, trial_id } : rest));
}

/** The sets logged on a day (on its workout), by exercise; empty when the day has no workout or no sets. */
export async function listDaySets(db: SQLiteDatabase, athleteId: number, date: ISODate): Promise<LoggedSet[]> {
  const rows = await db.getAllAsync<LoggedSet & { trial_id: number | null }>(
    `SELECT s.exercise_code, s.set_no, s.reps, s.load_kg, s.rpe, s.mean_velocity, s.trial_id, s.height_cm, s.distance_cm
     FROM set_log s JOIN workout w ON w.id = s.workout_id JOIN plan p ON p.id = w.plan_id
     WHERE p.athlete_id = ? AND w.date = ?
     ORDER BY s.exercise_code, s.set_no`,
    athleteId,
    date,
  );
  return rows.map(({ trial_id, ...rest }) => (trial_id != null ? { ...rest, trial_id } : rest));
}

/** Records a set, replacing what was logged for the same set before. */
export async function logSet(db: SQLiteDatabase, workoutId: number, s: LoggedSet): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync(
      `INSERT INTO set_log (workout_id, exercise_code, set_no, reps, load_kg, rpe, mean_velocity, trial_id, height_cm, distance_cm)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (workout_id, exercise_code, set_no) DO UPDATE SET
         reps = excluded.reps, load_kg = excluded.load_kg, rpe = excluded.rpe, mean_velocity = excluded.mean_velocity,
         trial_id = COALESCE(excluded.trial_id, set_log.trial_id),
         height_cm = excluded.height_cm, distance_cm = excluded.distance_cm`,
      workoutId,
      s.exercise_code,
      s.set_no,
      s.reps,
      s.load_kg,
      s.rpe,
      s.mean_velocity ?? null,
      s.trial_id ?? null,
      s.height_cm ?? null,
      s.distance_cm ?? null,
    );
  });
}

export async function unlogSet(db: SQLiteDatabase, workoutId: number, exerciseCode: string, setNo: number): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync('DELETE FROM set_log WHERE workout_id = ? AND exercise_code = ? AND set_no = ?', workoutId, exerciseCode, setNo);
  });
}

export type LastPerformance = { load_kg: number | null; reps: number };

/**
 * Reps and weight of the latest logged set of each exercise, same order as `lastLoads` (later date, then
 * later set, wins). A set with no weight is kept here so its reps still prefill; `lastLoads` skips it.
 */
export async function lastPerformed(db: SQLiteDatabase, athleteId: number): Promise<Record<string, LastPerformance>> {
  const rows = await db.getAllAsync<{ exercise_code: string; load_kg: number | null; reps: number }>(
    `SELECT s.exercise_code, s.load_kg, s.reps FROM set_log s
     JOIN workout w ON w.id = s.workout_id JOIN plan p ON p.id = w.plan_id
     WHERE p.athlete_id = ?
     ORDER BY w.date, s.set_no, s.id`,
    athleteId,
  );
  const out: Record<string, LastPerformance> = {};
  for (const r of rows) out[r.exercise_code] = { load_kg: r.load_kg, reps: r.reps };
  return out;
}

/**
 * Points a planned exercise at its alternate and moves sets already logged onto that code, keeping
 * set numbers, reps and weight. Refuses when the alternate already has sets, so two logs cannot merge.
 */
export async function applyExerciseSwap(
  db: SQLiteDatabase,
  workoutId: number,
  origin: string,
  fromCode: string,
  toCode: string,
): Promise<{ ok: true } | { ok: false; problem: string }> {
  return withWriteLock(db, async () => {
    let outcome: { ok: true } | { ok: false; problem: string } = { ok: true };
    await db.withTransactionAsync(async () => {
      const row = await db.getFirstAsync<{ swaps: string | null }>('SELECT swaps FROM workout WHERE id = ?', workoutId);
      if (!row) {
        outcome = { ok: false, problem: tr('这天没有安排训练') };
        return;
      }
      if (toCode !== fromCode) {
        const clash = await db.getFirstAsync('SELECT 1 AS x FROM set_log WHERE workout_id = ? AND exercise_code = ?', workoutId, toCode);
        if (clash) {
          outcome = { ok: false, problem: tr('这个备选今天已经在练') };
          return;
        }
        await db.runAsync('UPDATE set_log SET exercise_code = ? WHERE workout_id = ? AND exercise_code = ?', toCode, workoutId, fromCode);
      }
      await db.runAsync('UPDATE workout SET swaps = ? WHERE id = ?', JSON.stringify(nextSwaps(parseSwaps(row.swaps, workoutId), origin, toCode)), workoutId);
      await bumpDirtyRevUnlocked(db);
    });
    return outcome;
  });
}

/** The weight last used for each exercise across the athlete's workouts, to prefill the next session. */
export async function lastLoads(db: SQLiteDatabase, athleteId: number): Promise<Record<string, number>> {
  const rows = await db.getAllAsync<{ exercise_code: string; load_kg: number }>(
    `SELECT s.exercise_code, s.load_kg FROM set_log s
     JOIN workout w ON w.id = s.workout_id JOIN plan p ON p.id = w.plan_id
     WHERE p.athlete_id = ? AND s.load_kg IS NOT NULL
     ORDER BY w.date, s.set_no, s.id`,
    athleteId,
  );
  return Object.fromEntries(rows.map((r) => [r.exercise_code, r.load_kg]));
}
