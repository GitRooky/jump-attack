import { listCmjMeans, listExerciseSets, dailyLoadOf, listSessionLoads, listTestJumpDays, listVideoCmjSessions, saveDailyLoad, saveSessionLoad } from '../load';
import { migrate } from '../migrations';
import { addTrial, createAthlete, ensureSession } from '../repo';
import { saveDaySession } from '../sessions';
import { toISODate } from '@/domain/dates';
import { openMemoryDb } from '../testing/memoryDb';
import { getWorkout, logSet, setSessionLoad, startPlan, startWorkout } from '../training';

async function setup() {
  const db = openMemoryDb();
  await migrate(db);
  return db;
}

async function session(db: Awaited<ReturnType<typeof setup>>, id: string, metric: string, at: Date, values: number[]) {
  await ensureSession(db, id, 1, metric);
  await db.runAsync('UPDATE test_session SET started_at = ? WHERE id = ?', at.toISOString(), id);
  for (const value of values) await addTrial(db, { session_id: id, value });
}

it('reads a CMJ session as the mean of its best 3 jumps, or of all when fewer', async () => {
  const db = await setup();
  await session(db, 'a', 'cmj', new Date(2026, 10, 2, 9), [40, 44, 42, 30]);
  await session(db, 'b', 'cmj', new Date(2026, 10, 3, 9), [40, 42]);
  await session(db, 'c', 'sj', new Date(2026, 10, 3, 9), [50]);
  expect(await listCmjMeans(db, 1)).toEqual([
    { session_id: 'a', started_at: new Date(2026, 10, 2, 9).toISOString(), best: 42 },
    { session_id: 'b', started_at: new Date(2026, 10, 3, 9).toISOString(), best: 41 },
  ]);
});

it('keeps the session RPE and minutes a workout was given', async () => {
  const db = await setup();
  const planId = await startPlan(db, 1, { templateCode: 'jump-4-1', startDate: '2026-11-02', weekdays: [1, 3, 5] });
  const w = await startWorkout(db, { planId, date: '2026-11-02', sessionCode: 'A', readiness: 'unknown', cmjDrop: null, adjustments: [] });
  await startWorkout(db, { planId, date: '2026-11-04', sessionCode: 'B', readiness: 'unknown', cmjDrop: null, adjustments: [] });
  await setSessionLoad(db, w.id, { rpe: 7, minutes: 65 });
  expect(await getWorkout(db, planId, '2026-11-02')).toMatchObject({ sessionRpe: 7, durationMin: 65 });
  // The load counts for the day the session was actually trained (its start), not for the day it was planned on.
  expect(await listSessionLoads(db, 1)).toEqual([{ date: toISODate(new Date(w.startedAt)), rpe: 7, minutes: 65 }]);
});

describe('a day logged by hand', () => {
  it('keeps one RPE and minutes per day, and no row on a day without a load', async () => {
    const db = await setup();
    await saveDailyLoad(db, 1, '2026-11-05', { rpe: 8, minutes: 60 });
    await saveDailyLoad(db, 1, '2026-11-05', { rpe: 7.5, minutes: 45 });
    expect(await listSessionLoads(db, 1)).toEqual([{ date: '2026-11-05', rpe: 7.5, minutes: 45 }]);
    expect(await dailyLoadOf(db, 1, '2026-11-05')).toEqual({ rpe: 7.5, minutes: 45, hint: null });

    await saveDailyLoad(db, 1, '2026-11-05', { rpe: null, minutes: null });
    expect(await listSessionLoads(db, 1)).toEqual([]);
    expect(await dailyLoadOf(db, 1, '2026-11-05')).toEqual({ rpe: null, minutes: null, hint: null });
  });

  it('is left out of another athlete’s load', async () => {
    const db = await setup();
    const other = await createAthlete(db, '队友');
    await saveDailyLoad(db, 1, '2026-11-05', { rpe: 8, minutes: 60 });
    expect(await listSessionLoads(db, other)).toEqual([]);
    expect(await dailyLoadOf(db, other, '2026-11-05')).toEqual({ rpe: null, minutes: null, hint: null });
  });

  it('goes onto the day’s workout when the day has one, so the workout card and this agree', async () => {
    const db = await setup();
    const planId = await startPlan(db, 1, { templateCode: 'jump-4-1', startDate: '2026-11-02', weekdays: [1, 3, 5] });
    const w = await startWorkout(db, { planId, date: '2026-11-02', sessionCode: 'A', readiness: 'unknown', cmjDrop: null, adjustments: [] });
    await saveDailyLoad(db, 1, '2026-11-02', { rpe: 9, minutes: 50 });
    expect(await getWorkout(db, planId, '2026-11-02')).toMatchObject({ sessionRpe: 9, durationMin: 50 });
    // Hand-logged rows never double up with a workout's own load.
    expect(await db.getAllAsync('SELECT * FROM daily_load')).toEqual([]);
    expect(await listSessionLoads(db, 1)).toEqual([{ date: toISODate(new Date(w.startedAt)), rpe: 9, minutes: 50 }]);
    // Clearing it empties the workout's load too.
    await saveDailyLoad(db, 1, '2026-11-02', { rpe: null, minutes: null });
    const cleared = await getWorkout(db, planId, '2026-11-02');
    expect(cleared?.sessionRpe).toBeUndefined();
    expect(cleared?.durationMin).toBeUndefined();
  });

  it('prefers the workout’s own load when both were ever written for one day', async () => {
    const db = await setup();
    const planId = await startPlan(db, 1, { templateCode: 'jump-4-1', startDate: '2026-11-02', weekdays: [1, 3, 5] });
    const w = await startWorkout(db, { planId, date: '2026-11-02', sessionCode: 'A', readiness: 'unknown', cmjDrop: null, adjustments: [] });
    await setSessionLoad(db, w.id, { rpe: 6, minutes: 30 });
    // Rows of this shape come from an older database or a restored backup.
    await db.runAsync('INSERT INTO daily_load (athlete_id, date, rpe, minutes) VALUES (?, ?, ?, ?)', 1, toISODate(new Date(w.startedAt)), 10, 90);
    expect(await listSessionLoads(db, 1)).toEqual([{ date: toISODate(new Date(w.startedAt)), rpe: 6, minutes: 30 }]);
  });

  it('offers the workout’s clock as the minutes hint', async () => {
    const db = await setup();
    const planId = await startPlan(db, 1, { templateCode: 'jump-4-1', startDate: '2026-11-02', weekdays: [1, 3, 5] });
    const w = await startWorkout(db, { planId, date: '2026-11-02', sessionCode: 'A', readiness: 'unknown', cmjDrop: null, adjustments: [] });
    await db.runAsync('UPDATE workout SET start_time = ?, finished_at = ? WHERE id = ?', '18:00', '2026-11-02T19:15:00', w.id);
    expect(await dailyLoadOf(db, 1, '2026-11-02')).toEqual({ rpe: null, minutes: null, hint: 75 });
  });
});

describe('a day of several sessions', () => {
  const morning = { name: '力量', focus: '下肢', items: [] };
  const afternoon = { name: '田径', focus: '起跳', items: [] };

  it('keeps one RPE and minutes per session, one entry each', async () => {
    const db = await setup();
    const a = await saveDaySession(db, 1, '2026-11-05', morning);
    const b = await saveDaySession(db, 1, '2026-11-05', afternoon);
    await saveSessionLoad(db, 1, a, { rpe: 8, minutes: 40 });
    await saveSessionLoad(db, 1, b, { rpe: 6, minutes: 30 });
    expect(await listSessionLoads(db, 1)).toEqual([
      { date: '2026-11-05', rpe: 8, minutes: 40 },
      { date: '2026-11-05', rpe: 6, minutes: 30 },
    ]);
    // Each session keeps its own; clearing one leaves the other.
    await saveSessionLoad(db, 1, b, { rpe: null, minutes: null });
    expect(await listSessionLoads(db, 1)).toEqual([{ date: '2026-11-05', rpe: 8, minutes: 40 }]);
  });

  it('wins over the day-level load, and clears it so nothing is counted twice', async () => {
    const db = await setup();
    const planId = await startPlan(db, 1, { templateCode: 'jump-4-1', startDate: '2026-11-02', weekdays: [1, 3, 5] });
    const w = await startWorkout(db, { planId, date: '2026-11-02', sessionCode: 'A', readiness: 'unknown', cmjDrop: null, adjustments: [] });
    await setSessionLoad(db, w.id, { rpe: 7, minutes: 60 });
    const a = await saveDaySession(db, 1, '2026-11-02', morning);
    const b = await saveDaySession(db, 1, '2026-11-02', afternoon);

    await saveSessionLoad(db, 1, a, { rpe: 8, minutes: 40 });
    expect(await getWorkout(db, planId, '2026-11-02')).not.toHaveProperty('sessionRpe');
    await saveSessionLoad(db, 1, b, { rpe: 6, minutes: 30 });

    const loads = await listSessionLoads(db, 1);
    expect(loads.map((l) => [l.rpe, l.minutes])).toEqual([
      [8, 40],
      [6, 30],
    ]);
    expect(loads.map((l) => l.date)).toEqual(['2026-11-02', '2026-11-02']);
    // The day-level hole is left empty: a hand-logged row for the same day would have been dropped too.
    expect(await dailyLoadOf(db, 1, '2026-11-02')).toEqual({ rpe: null, minutes: null, hint: null });
  });

  it('leaves one session’s load off the day until both are there', async () => {
    const db = await setup();
    const a = await saveDaySession(db, 1, '2026-11-05', morning);
    await saveDaySession(db, 1, '2026-11-05', afternoon);
    await saveSessionLoad(db, 1, a, { rpe: 8, minutes: null });
    expect(await listSessionLoads(db, 1)).toEqual([]);
  });
});

it('counts jump-test attempts per local day', async () => {
  const db = await setup();
  await session(db, 'a', 'approach_touch', new Date(2026, 10, 2, 18), [310, 312]);
  await session(db, 'b', 'cmj', new Date(2026, 10, 2, 9), [40]);
  await session(db, 'c', 'cmj', new Date(2026, 10, 3, 9), [40, 41, 42]);
  await session(db, 'd', 'sprint_20', new Date(2026, 10, 3, 9), [3.1]);
  expect(await listTestJumpDays(db, 1)).toEqual([
    { date: '2026-11-02', jumps: 3 },
    { date: '2026-11-03', jumps: 3 },
  ]);
});

it('lists every logged set with its day, template, load and reps', async () => {
  const db = await setup();
  const planId = await startPlan(db, 1, { templateCode: 'jump-4-1', startDate: '2026-11-02', weekdays: [1, 3, 5] });
  const first = await startWorkout(db, { planId, date: '2026-11-02', sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
  await logSet(db, first.id, { exercise_code: 'back_squat', set_no: 1, reps: 5, load_kg: 100, rpe: 8 });
  await logSet(db, first.id, { exercise_code: 'squat_jump', set_no: 1, reps: 3, load_kg: null, rpe: null });
  const second = await startWorkout(db, { planId, date: '2026-11-04', sessionCode: 'B', readiness: 'ready', cmjDrop: null, adjustments: [] });
  await logSet(db, second.id, { exercise_code: 'back_squat', set_no: 1, reps: 3, load_kg: 110, rpe: 8 });

  expect(await listExerciseSets(db, 1)).toEqual([
    { date: '2026-11-02', template_code: 'jump-4-1', exercise_code: 'back_squat', reps: 5, load_kg: 100, height_cm: null, distance_cm: null },
    { date: '2026-11-02', template_code: 'jump-4-1', exercise_code: 'squat_jump', reps: 3, load_kg: null, height_cm: null, distance_cm: null },
    { date: '2026-11-04', template_code: 'jump-4-1', exercise_code: 'back_squat', reps: 3, load_kg: 110, height_cm: null, distance_cm: null },
  ]);
});

it('tells the CMJ sessions measured from video from the typed-in ones', async () => {
  const db = await setup();
  await session(db, 'typed', 'cmj', new Date(2026, 10, 2, 9), [55]);
  await ensureSession(db, 'filmed', 1, 'cmj');
  await addTrial(db, { session_id: 'filmed', value: 30.7, flight_ms: 500, fps: 60, detail: { source: 'video' } });
  await ensureSession(db, 'sj', 1, 'sj');
  await addTrial(db, { session_id: 'sj', value: 40, flight_ms: 570, fps: 240 });
  expect(await listVideoCmjSessions(db, 1)).toEqual(new Set(['filmed']));
});
