import { migrate } from '../migrations';
import { createAthlete } from '../repo';
import { openMemoryDb } from '../testing/memoryDb';
import { applyExerciseSwap, endPlan, finishWorkout, getActivePlan, getWorkout, lastLoads, lastPerformed, listDaySets, listReachDays, listSets, listWorkouts, logSet, setBlocks, setWorkoutReach, setWorkoutStartTime, startPlan, startWorkout, unlogSet } from '../training';
import { addVbtSet, getVbtTrial } from '../vbt';

async function setup() {
  const db = openMemoryDb();
  await migrate(db);
  return db;
}

const settings = { templateCode: 'jump-4-1', startDate: '2026-10-21', weekdays: [5, 1, 3] };

describe('plans', () => {
  it('keeps one active plan per athlete', async () => {
    const db = await setup();
    const first = await startPlan(db, 1, settings);
    const second = await startPlan(db, 1, { ...settings, templateCode: 'jump-maintain-2', weekdays: [2, 5] });
    const other = await createAthlete(db, '队员');
    await startPlan(db, other, settings);

    const active = await getActivePlan(db, 1);
    expect(active).toEqual({ id: second, athleteId: 1, templateCode: 'jump-maintain-2', startDate: '2026-10-21', weekdays: [2, 5], deloads: [], blocks: [], weekMarks: [] });
    expect(first).not.toBe(second);

    await endPlan(db, second);
    expect(await getActivePlan(db, 1)).toBeNull();
    expect((await getActivePlan(db, other))?.weekdays).toEqual([1, 3, 5]);
  });
});

describe('block plans', () => {
  it('stores the blocks and replaces them after a suggestion', async () => {
    const db = await setup();
    const blocks = [{ start: '2026-10-19', type: 'reactive' as const, reason: '跳深 RSI 1.60，不到 2.0' }];
    const id = await startPlan(db, 1, { templateCode: 'dunk-blocks', startDate: '2026-10-19', weekdays: [1, 3, 5], blocks });
    expect((await getActivePlan(db, 1))?.blocks).toEqual(blocks);

    const next = [...blocks, { start: '2026-11-16', type: 'transfer' as const }];
    await setBlocks(db, id, next);
    expect((await getActivePlan(db, 1))?.blocks).toEqual(next);
  });
});

describe('workouts and sets', () => {
  it('freezes readiness at the first start and upserts logged sets', async () => {
    const db = await setup();
    const planId = await startPlan(db, 1, settings);
    const adjustments = [{ code: 'back_squat', name: '杠铃后蹲', change: '4 组 → 3 组' }];
    const w = await startWorkout(db, { planId, date: '2026-10-26', sessionCode: 'A', readiness: 'fatigued', cmjDrop: 0.06, adjustments });
    const again = await startWorkout(db, { planId, date: '2026-10-26', sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
    expect(again).toMatchObject({ id: w.id, readiness: 'fatigued', cmjDrop: 0.06, adjustments, finishedAt: null });

    await logSet(db, w.id, { exercise_code: 'back_squat', set_no: 1, reps: 5, load_kg: 100, rpe: 7 });
    await logSet(db, w.id, { exercise_code: 'back_squat', set_no: 1, reps: 4, load_kg: 102.5, rpe: 8 });
    await logSet(db, w.id, { exercise_code: 'back_squat', set_no: 2, reps: 5, load_kg: 105, rpe: 8 });
    await logSet(db, w.id, { exercise_code: 'squat_jump', set_no: 1, reps: 5, load_kg: null, rpe: null });
    await unlogSet(db, w.id, 'squat_jump', 1);
    expect(await listSets(db, w.id)).toEqual([
      { exercise_code: 'back_squat', set_no: 1, reps: 4, load_kg: 102.5, rpe: 8, mean_velocity: null, height_cm: null, distance_cm: null },
      { exercise_code: 'back_squat', set_no: 2, reps: 5, load_kg: 105, rpe: 8, mean_velocity: null, height_cm: null, distance_cm: null },
    ]);
    expect(await lastLoads(db, 1)).toEqual({ back_squat: 105 });

    await finishWorkout(db, w.id);
    const [done] = await listWorkouts(db, planId);
    expect(done.finishedAt).not.toBeNull();
  });

  it('keeps the height or the distance a set was done over, in cm', async () => {
    const db = await setup();
    const planId = await startPlan(db, 1, settings);
    const w = await startWorkout(db, { planId, date: '2026-12-24', sessionCode: 'B', readiness: 'ready', cmjDrop: null, adjustments: [] });
    // A box jump over 30 inches, a bound for 2.5 m, and a lift with neither.
    await logSet(db, w.id, { exercise_code: 'box_jump', set_no: 1, reps: 5, load_kg: null, rpe: null, height_cm: 76.2 });
    await logSet(db, w.id, { exercise_code: 'box_jump', set_no: 2, reps: 5, load_kg: null, rpe: null, height_cm: 91.4 });
    await logSet(db, w.id, { exercise_code: 'bound', set_no: 1, reps: 6, load_kg: null, rpe: null, distance_cm: 250 });
    await logSet(db, w.id, { exercise_code: 'back_squat', set_no: 1, reps: 5, load_kg: 100, rpe: 8 });
    const sets = await listSets(db, w.id);
    expect(sets.map((s) => [s.exercise_code, s.set_no, s.height_cm, s.distance_cm])).toEqual([
      ['back_squat', 1, null, null],
      ['bound', 1, null, 250],
      ['box_jump', 1, 76.2, null],
      ['box_jump', 2, 91.4, null],
    ]);
    // The day's sets come back the same way.
    expect((await listDaySets(db, 1, '2026-12-24')).map((s) => s.height_cm ?? s.distance_cm)).toEqual([null, 250, 76.2, 91.4]);
    // Re-logging a set without a height puts it back to none.
    await logSet(db, w.id, { exercise_code: 'box_jump', set_no: 1, reps: 5, load_kg: null, rpe: null });
    expect((await listSets(db, w.id)).find((s) => s.exercise_code === 'box_jump' && s.set_no === 1)?.height_cm).toBeNull();
  });

  it('links a workout set to a tracked VBT trial with its trajectory', async () => {
    const db = await setup();
    const planId = await startPlan(db, 1, settings);
    const w = await startWorkout(db, { planId, date: '2026-12-01', sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
    const trialId = await addVbtSet(db, 1, 'vbt-s1', 'vbt_squat', {
      load: 110,
      v: 0.72,
      reps: 3,
      source: 'video',
      plateCm: 35,
      videoUri: 'file:///docs/videos/vbt-s1.mp4',
      track: { d: 180, cm: 35, ts: 1, fps: 60, inc: [1], s: [[0, 30000, 60000, 950], [16667, 30000, 59000, 950]] },
    });
    await logSet(db, w.id, { exercise_code: 'back_squat', set_no: 1, reps: 3, load_kg: 110, rpe: 8, mean_velocity: 0.72, trial_id: trialId });

    const [logged] = await listSets(db, w.id);
    expect(logged).toMatchObject({ exercise_code: 'back_squat', set_no: 1, mean_velocity: 0.72, trial_id: trialId });
    const trial = await getVbtTrial(db, trialId);
    expect(trial).toMatchObject({ id: trialId, lift: 'vbt_squat', load: 110, plateCm: 35, videoUri: 'file:///docs/videos/vbt-s1.mp4' });
    expect(trial?.track?.s).toHaveLength(2);
  });

  it('prefills the latest set’s reps and weight, and still the last weight that was not empty', async () => {
    const db = await setup();
    const planId = await startPlan(db, 1, settings);
    const other = await createAthlete(db, '队员');
    const otherPlan = await startPlan(db, other, settings);
    const first = await startWorkout(db, { planId, date: '2026-10-21', sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
    const second = await startWorkout(db, { planId, date: '2026-10-23', sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
    const theirs = await startWorkout(db, { planId: otherPlan, date: '2026-10-23', sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
    await logSet(db, first.id, { exercise_code: 'back_squat', set_no: 1, reps: 5, load_kg: 100, rpe: 8 });
    await logSet(db, first.id, { exercise_code: 'back_squat', set_no: 2, reps: 4, load_kg: 110, rpe: 8 });
    await logSet(db, second.id, { exercise_code: 'back_squat', set_no: 1, reps: 3, load_kg: 80, rpe: 7 });
    await logSet(db, second.id, { exercise_code: 'squat_jump', set_no: 1, reps: 6, load_kg: null, rpe: null });
    await logSet(db, theirs.id, { exercise_code: 'back_squat', set_no: 1, reps: 1, load_kg: 200, rpe: 9 });

    expect(await lastPerformed(db, 1)).toEqual({
      back_squat: { reps: 3, load_kg: 80 },
      squat_jump: { reps: 6, load_kg: null },
    });
    expect(await lastLoads(db, 1)).toEqual({ back_squat: 80 });

    // The latest set had no weight: reps still come from it, the last real weight stays for the bar.
    await logSet(db, second.id, { exercise_code: 'back_squat', set_no: 2, reps: 2, load_kg: null, rpe: null });
    expect(await lastPerformed(db, 1)).toMatchObject({ back_squat: { reps: 2, load_kg: null } });
    expect(await lastLoads(db, 1)).toEqual({ back_squat: 80 });
  });

  it('keeps the start time and the touch heights the athlete typed, and survives a bad cell', async () => {
    const db = await setup();
    const planId = await startPlan(db, 1, settings);
    const w = await startWorkout(db, { planId, date: '2026-10-26', sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
    expect(w).toMatchObject({ startTime: null, reach: null });

    await setWorkoutStartTime(db, w.id, '17:30');
    expect((await getWorkout(db, planId, '2026-10-26'))?.startTime).toBe('17:30');
    // Clearing it puts the app's own start back in charge.
    await setWorkoutStartTime(db, w.id, null);
    expect((await getWorkout(db, planId, '2026-10-26'))?.startTime).toBeNull();

    await setWorkoutReach(db, w.id, { stand: 318, step3: 330 });
    expect((await getWorkout(db, planId, '2026-10-26'))?.reach).toEqual({ stand: 318, step3: 330 });
    // Emptying the last height leaves no record rather than an empty object.
    await setWorkoutReach(db, w.id, {});
    expect((await getWorkout(db, planId, '2026-10-26'))?.reach).toBeNull();

    // A cell that isn't touch heights is no record at all, so the session still opens.
    await db.runAsync("UPDATE workout SET reach = 'nope' WHERE id = ?", w.id);
    expect((await getWorkout(db, planId, '2026-10-26'))?.reach).toBeNull();
    await db.runAsync(`UPDATE workout SET reach = '{"stand":"318","step2":326}' WHERE id = ?`, w.id);
    expect((await getWorkout(db, planId, '2026-10-26'))?.reach).toEqual({ step2: 326 });
  });

  it('lists the sessions that recorded touch heights, oldest day first, for 历史', async () => {
    const db = await setup();
    const planId = await startPlan(db, 1, settings);
    const later = await startWorkout(db, { planId, date: '2026-10-28', sessionCode: 'B', readiness: 'ready', cmjDrop: null, adjustments: [] });
    const first = await startWorkout(db, { planId, date: '2026-10-26', sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
    // A session nobody measured heights in has nothing to show.
    await startWorkout(db, { planId, date: '2026-10-30', sessionCode: 'C', readiness: 'ready', cmjDrop: null, adjustments: [] });
    await setWorkoutReach(db, later.id, { step2: 326 });
    await setWorkoutReach(db, first.id, { stand: 318, step1: 322, step3: 330 });
    // Another athlete's sessions never appear in these.
    const other = await createAthlete(db, '队员');
    const otherPlan = await startPlan(db, other, settings);
    const theirs = await startWorkout(db, { planId: otherPlan, date: '2026-10-27', sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
    await setWorkoutReach(db, theirs.id, { stand: 300 });

    expect(await listReachDays(db, 1)).toEqual([
      { date: '2026-10-26', reach: { stand: 318, step1: 322, step3: 330 } },
      { date: '2026-10-28', reach: { step2: 326 } },
    ]);
  });

  it('keeps a floor swap, and the sets already logged, across a reload', async () => {
    const db = await setup();
    const planId = await startPlan(db, 1, settings);
    const w = await startWorkout(db, { planId, date: '2026-10-26', sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
    expect(w.swaps).toEqual({});
    await logSet(db, w.id, { exercise_code: 'back_squat', set_no: 1, reps: 3, load_kg: 100, rpe: 8, mean_velocity: 0.55 });
    await logSet(db, w.id, { exercise_code: 'squat_jump', set_no: 1, reps: 5, load_kg: null, rpe: null });

    expect(await applyExerciseSwap(db, w.id, 'back_squat', 'back_squat', 'smith_squat')).toEqual({ ok: true });
    expect((await getWorkout(db, planId, '2026-10-26'))?.swaps).toEqual({ back_squat: 'smith_squat' });
    expect(await listSets(db, w.id)).toEqual([
      { exercise_code: 'smith_squat', set_no: 1, reps: 3, load_kg: 100, rpe: 8, mean_velocity: 0.55, height_cm: null, distance_cm: null },
      { exercise_code: 'squat_jump', set_no: 1, reps: 5, load_kg: null, rpe: null, mean_velocity: null, height_cm: null, distance_cm: null },
    ]);

    // The alternate already has a set: leave both logs where they are.
    expect(await applyExerciseSwap(db, w.id, 'squat_jump', 'squat_jump', 'smith_squat')).toEqual({ ok: false, problem: '这个备选今天已经在练' });
    expect(await listSets(db, w.id)).toHaveLength(2);

    expect(await applyExerciseSwap(db, w.id, 'back_squat', 'smith_squat', 'back_squat')).toEqual({ ok: true });
    expect((await getWorkout(db, planId, '2026-10-26'))?.swaps).toEqual({});
    expect((await listSets(db, w.id))[0]).toMatchObject({ exercise_code: 'back_squat', set_no: 1, reps: 3, load_kg: 100 });

    await db.runAsync("UPDATE workout SET swaps = 'nope' WHERE id = ?", w.id);
    expect((await getWorkout(db, planId, '2026-10-26'))?.swaps).toEqual({});
  });
});
