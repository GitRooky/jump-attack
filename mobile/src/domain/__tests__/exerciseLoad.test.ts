import {
  exerciseName,
  exerciseSeries,
  exerciseTotals,
  exerciseUses,
  firstExerciseDate,
  type ExerciseSetRow,
} from '../exerciseLoad';

const row = (date: string, code: string, reps: number, loadKg: number | null, templateCode = 'jump-4-1'): ExerciseSetRow => ({
  date,
  templateCode,
  code,
  reps,
  loadKg,
});

const rows: ExerciseSetRow[] = [
  row('2026-11-02', 'back_squat', 5, 100),
  row('2026-11-02', 'back_squat', 5, 105),
  row('2026-11-02', 'squat_jump', 3, null),
  row('2026-11-04', 'back_squat', 3, 110),
  row('2026-11-04', 'squat_jump', 3, null),
  row('2026-11-10', 'pogo', 15, null),
];

describe('the exercise list', () => {
  it('sums up every exercise the athlete has logged, most recently used first', () => {
    const uses = exerciseUses(rows);
    expect(uses.map((u) => u.code)).toEqual(['pogo', 'back_squat', 'squat_jump']);
    expect(uses.find((u) => u.code === 'back_squat')).toEqual({
      code: 'back_squat',
      name: '杠铃后蹲',
      days: 2,
      sets: 3,
      reps: 13,
      firstDate: '2026-11-02',
      lastDate: '2026-11-04',
      loadKg: 110,
    });
    // A bodyweight exercise says so by having no load at all.
    expect(uses.find((u) => u.code === 'squat_jump')?.loadKg).toBeNull();
  });

  it('names an exercise through the plan it was logged in, falling back to the code', () => {
    expect(exerciseName('jump-4-1', 'back_squat')).toBe('杠铃后蹲');
    expect(exerciseName('jump-4-1', 'not_an_exercise')).toBe('not_an_exercise');
    expect(exerciseUses([])).toEqual([]);
  });
});

describe('one exercise over a stretch of days', () => {
  it('gives the day’s heaviest set, reps and sets, oldest first', () => {
    expect(exerciseSeries(rows, 'back_squat', '2026-11-01', '2026-11-30')).toEqual([
      { date: '2026-11-02', loadKg: 105, reps: 10, sets: 2 },
      { date: '2026-11-04', loadKg: 110, reps: 3, sets: 1 },
    ]);
  });

  it('leaves out other exercises and the days outside the range', () => {
    expect(exerciseSeries(rows, 'back_squat', '2026-11-03', '2026-11-30').map((d) => d.date)).toEqual(['2026-11-04']);
    expect(exerciseSeries(rows, 'pogo', '2026-11-01', '2026-11-30')).toEqual([{ date: '2026-11-10', loadKg: null, reps: 15, sets: 1 }]);
    expect(exerciseSeries(rows, 'deadlift', '2026-11-01', '2026-11-30')).toEqual([]);
  });

  it('adds the range up: days, sets, reps, heaviest set and lifted volume', () => {
    expect(exerciseTotals(rows, 'back_squat', '2026-11-01', '2026-11-30')).toEqual({
      sessions: 2,
      sets: 3,
      reps: 13,
      maxLoadKg: 110,
      // 5 × 100 + 5 × 105 + 3 × 110
      volumeKg: 1355,
    });
    // Bodyweight sets count as sets and reps, but add no volume.
    expect(exerciseTotals(rows, 'squat_jump', '2026-11-01', '2026-11-30')).toEqual({ sessions: 2, sets: 2, reps: 6, maxLoadKg: null, volumeKg: 0 });
    expect(exerciseTotals(rows, 'deadlift', '2026-11-01', '2026-11-30')).toEqual({ sessions: 0, sets: 0, reps: 0, maxLoadKg: null, volumeKg: 0 });
  });

  it('knows the first day anything was logged', () => {
    expect(firstExerciseDate(rows)).toBe('2026-11-02');
    expect(firstExerciseDate([])).toBeNull();
  });
});

describe('an exercise measured over a height or a distance', () => {
  // A jump for height (cm, inches converted on the way in) and a bound for distance; the lift has neither.
  const measured: ExerciseSetRow[] = [
    { ...row('2026-12-15', 'two_step_jump', 5, null), heightCm: 312 },
    { ...row('2026-12-15', 'two_step_jump', 5, null), heightCm: 316 },
    { ...row('2026-12-15', 'two_step_jump', 5, null), heightCm: null },
    { ...row('2026-12-23', 'two_step_jump', 3, null), heightCm: 76.2, distanceCm: 250 },
    { ...row('2026-12-23', 'bound', 5, null), distanceCm: 240 },
    { ...row('2026-12-23', 'bound', 5, null), distanceCm: 255 },
  ];

  it('reads the day’s highest and farthest, and leaves a set without one out', () => {
    expect(exerciseSeries(measured, 'two_step_jump', '2026-12-01', '2026-12-31')).toEqual([
      { date: '2026-12-15', loadKg: null, reps: 15, sets: 3, heightCm: 316 },
      { date: '2026-12-23', loadKg: null, reps: 3, sets: 1, heightCm: 76.2, distanceCm: 250 },
    ]);
    expect(exerciseSeries(measured, 'bound', '2026-12-01', '2026-12-31')).toEqual([
      { date: '2026-12-23', loadKg: null, reps: 10, sets: 2, distanceCm: 255 },
    ]);
    // A lift is drawn on load, reps and sets only: no cm keys at all.
    expect(exerciseSeries(rows, 'back_squat', '2026-11-01', '2026-11-30')[0]).toEqual({ date: '2026-11-02', loadKg: 105, reps: 10, sets: 2 });
  });

  it('keeps the best of each in the exercise list and in the range totals', () => {
    const use = exerciseUses(measured).find((u) => u.code === 'two_step_jump')!;
    expect(use).toMatchObject({ days: 2, sets: 4, reps: 18, heightCm: 316, distanceCm: 250 });
    expect(exerciseUses(measured).find((u) => u.code === 'bound')!.heightCm).toBeUndefined();
    expect(exerciseTotals(measured, 'two_step_jump', '2026-12-01', '2026-12-31')).toEqual({
      sessions: 2,
      sets: 4,
      reps: 18,
      maxLoadKg: null,
      volumeKg: 0,
      maxHeightCm: 316,
      maxDistanceCm: 250,
    });
    // Nothing measured: the totals carry no height or distance key at all (the shape they always had).
    expect(exerciseTotals(rows, 'back_squat', '2026-11-01', '2026-11-30')).not.toHaveProperty('maxHeightCm');
  });
});

