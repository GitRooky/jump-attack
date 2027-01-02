import { addDays } from '../dates';
import { acwrOn, ACWR_HIGH, ACUTE_LAMBDA, CHRONIC_LAMBDA, clockMinutes, ewma, jumpLoads, loadNote, loadOn, loadSeries, MIN_LOAD_DAYS, MONOTONY_HIGH, rpeCoverage, sessionLoad, sessionLoads, weekLoad, WEEK_DAYS, workoutMinutes, type DailyLoad } from '../load';
import { BLOCK_PLAN_CODE, exerciseIn } from '../templates';

const start = '2026-10-01';
const days = (loads: number[]): DailyLoad[] => loads.map((load, i) => ({ date: addDays(start, i), load }));

describe('ewma (trackload: λ = 2 ÷ (N + 1), first day = its own load)', () => {
  it('uses 7- and 28-day constants', () => {
    expect(ACUTE_LAMBDA).toBe(0.25);
    expect(CHRONIC_LAMBDA).toBeCloseTo(0.069, 3);
  });

  it('carries each day forward: EWMA = load × λ + yesterday × (1 − λ)', () => {
    // 100, then 0.25 × 0 + 0.75 × 100 = 75, then 0.25 × 200 + 0.75 × 75 = 106.25.
    expect(ewma([100, 0, 200], ACUTE_LAMBDA)).toEqual([100, 75, 106.25]);
  });
});

describe('loadSeries (the curves the 「生成负荷曲线」 screen draws)', () => {
  // 30 days at 100, then a week at 300: the acute average climbs while the chronic one lags behind.
  const history = days([...Array(30).fill(100), ...Array(7).fill(300)]);
  const last = addDays(start, 36);

  it('reads one point per day over the chosen range, with the averages built from the whole history', () => {
    const series = loadSeries(history, addDays(last, -6), last);
    expect(series).toHaveLength(7);
    expect(series[6].date).toBe(last);
    // Its ratio is the one acwrOn reads: same inputs, same number.
    expect(series[6].acwr).toBeCloseTo(acwrOn(history, last)!, 10);
    expect(series[0].acute).toBeLessThan(series[6].acute);
    expect(series[6].acwr!).toBeGreaterThan(series[0].acwr!);
  });

  it('leaves the ratio out until 28 days of history are there', () => {
    const short = days([100, 100, 100]);
    const series = loadSeries(short, addDays(start, -1), addDays(start, 2));
    expect(series.every((p) => p.acwr == null)).toBe(true);
    expect(loadSeries(short, addDays(start, 1), addDays(start, 2)).map((p) => p.load)).toEqual([100, 100]);
    expect(loadSeries(short, addDays(start, 5), addDays(start, 2))).toEqual([]);
  });

  it('has nothing to draw without any load', () => {
    expect(loadSeries([], start, addDays(start, 6))).toEqual([]);
  });
});

describe('acwrOn', () => {
  it('needs 28 days from the first load before the chronic load means anything', () => {
    expect(MIN_LOAD_DAYS).toBe(28);
    const steady = days(Array(27).fill(100));
    expect(acwrOn(steady, addDays(start, 26))).toBeNull();
    expect(acwrOn([...steady, ...days([100]).map((d) => ({ ...d, date: addDays(start, 27) }))], addDays(start, 27))).toBeCloseTo(1, 6);
  });

  it('fills days without training with zero load', () => {
    // 100 a day for four weeks, then a week off: the acute load falls faster than the chronic.
    const loads = days(Array(28).fill(100));
    const ratio = acwrOn(loads, addDays(start, 34))!;
    expect(ratio).toBeCloseTo(0.75 ** 7 / (1 - 2 / 29) ** 7, 6);
  });

  it('adds up two sessions on one day', () => {
    const loads = [...days(Array(28).fill(100)), { date: addDays(start, 27), load: 300 }];
    // Day 28 is 400 instead of 100: acute 100 + 0.25 × 300, chronic 100 + 2/29 × 300.
    expect(acwrOn(loads, addDays(start, 27))).toBeCloseTo((100 + 0.25 * 300) / (100 + (2 / 29) * 300), 6);
  });

  it('guards against invalid dates or extreme date spans without throwing RangeError or OOM', () => {
    expect(acwrOn([{ date: '0000-bad', load: 100 }], start)).toBeNull();
    expect(loadNote('整体负荷', [{ date: '0000-bad', load: 100 }], start)).toBeNull();
    expect(acwrOn([{ date: 'not-a-date', load: 100 }], start)).toBeNull();
    expect(loadNote('整体负荷', [{ date: 'not-a-date', load: 100 }], start)).toBeNull();
    expect(acwrOn([{ date: '0001-01-01', load: 100 }], start)).toBeNull();
    expect(loadNote('整体负荷', [{ date: '0001-01-01', load: 100 }], start)).toBeNull();
  });
});

describe('sessionLoad', () => {
  it('is minutes × session RPE, in arbitrary units', () => {
    expect(sessionLoad(60, 7)).toBe(420);
    expect(sessionLoad(null, 7)).toBeNull();
  });

  it('adds up the sessions of one day: two sessions are one day’s load', () => {
    const loads: DailyLoad[] = [
      { date: '2026-11-02', load: 320 },
      { date: '2026-11-02', load: 180 },
      { date: '2026-11-03', load: 420 },
    ];
    expect(loadOn(loads, '2026-11-02')).toBe(500);
    expect(loadOn(loads, '2026-11-03')).toBe(420);
    expect(loadOn(loads, '2026-11-04')).toBeNull();
  });

  it('reads a day’s sessions into their own loads, leaving out the ones not logged yet', () => {
    expect(sessionLoads([{ rpe: 8, minutes: 40 }, { rpe: null, minutes: 30 }, { rpe: 6, minutes: 30 }])).toEqual([
      { rpe: 8, minutes: 40, load: 320 },
      { rpe: 6, minutes: 30, load: 180 },
    ]);
  });

  it('feeds the daily series the sum of a day’s sessions, so acute ÷ chronic reads the whole day', () => {
    const single: DailyLoad[] = [{ date: '2026-11-02', load: 500 }];
    const twoSessions: DailyLoad[] = [
      { date: '2026-11-02', load: 320 },
      { date: '2026-11-02', load: 180 },
    ];
    const series = (loads: DailyLoad[]) => loadSeries(loads, '2026-11-02', '2026-11-02')[0].load;
    expect(series(twoSessions)).toBe(series(single));
    expect(loadSeries(twoSessions, '2026-11-02', '2026-11-02')[0].acute).toBe(loadSeries(single, '2026-11-02', '2026-11-02')[0].acute);
  });

  it('takes the minutes from start to finish when they are believable', () => {
    expect(workoutMinutes('2026-11-02T17:00:00Z', '2026-11-02T18:05:20Z')).toBe(65);
    expect(workoutMinutes('2026-11-02T17:00:00Z', null)).toBeNull();
    // Started and ticked off the next day: not a real duration.
    expect(workoutMinutes('2026-11-02T17:00:00Z', '2026-11-03T09:00:00Z')).toBeNull();
  });

  it('measures from the start time the athlete typed instead, when there is one', () => {
    // Trained 17:30–18:35 local, ticked off at 18:35:20 the same evening.
    const finished = new Date(2026, 10, 2, 18, 35, 20).toISOString();
    expect(clockMinutes('2026-11-02', '17:30', finished)).toBe(65);
    expect(clockMinutes('2026-11-02', '18:10', finished)).toBe(25);
    expect(clockMinutes('2026-11-02', '17:30', null)).toBeNull();
    // Finished the next morning: not a duration anyone trained.
    expect(clockMinutes('2026-11-02', '17:30', new Date(2026, 10, 3, 9).toISOString())).toBeNull();
    // A start time that isn't one gives no minutes rather than NaN.
    expect(clockMinutes('2026-11-02', 'nope', finished)).toBeNull();
  });
});

describe('loadNote', () => {
  it('compares this week with last until there are 28 days', () => {
    const loads = days([...Array(7).fill(100), ...Array(7).fill(150)]);
    expect(loadNote('整体负荷', loads, addDays(start, 13))).toEqual({ text: '整体负荷：最近 7 天比之前 7 天高 50%', high: false });
    expect(loadNote('整体负荷', days([300]), start)).toEqual({ text: '整体负荷：记满 28 天后，再和你习惯的负荷比', high: false });
    expect(loadNote('整体负荷', [], start)).toBeNull();
  });

  it('says how far this week is from what the athlete is used to, never “injury risk”', () => {
    expect(ACWR_HIGH).toBe(1.5);
    // A month at 100, then a week at 300.
    const loads = days([...Array(28).fill(100), ...Array(7).fill(300)]);
    const note = loadNote('跳跃负荷', loads, addDays(start, 34))!;
    const ratio = acwrOn(loads, addDays(start, 34))!;
    expect(ratio).toBeGreaterThan(ACWR_HIGH);
    expect(note).toEqual({ text: `跳跃负荷：这周比你习惯的高 ${Math.round((ratio - 1) * 100)}%`, high: true });
    expect(note.text).not.toContain('伤');
    expect(loadNote('跳跃负荷', days(Array(30).fill(100)), addDays(start, 29))).toEqual({ text: '跳跃负荷：这周和你习惯的差不多', high: false });
  });
});

describe('weekLoad (Foster 1998: monotony = mean ÷ SD of the week’s daily loads, strain = weekly load × monotony)', () => {
  // The seven days ending on the day given: rest days are zero, the same way the EWMA series fills them.
  const end = addDays(start, 6);

  it('reads the seven days ending on the day given, weeks of 7 by default', () => {
    expect(WEEK_DAYS).toBe(7);
    expect(MONOTONY_HIGH).toBe(2);
    const w = weekLoad([{ date: start, load: 1200 }], end)!;
    expect(w).toMatchObject({ from: start, to: end, days: 7, total: 1200, daysWithLoad: 1 });
    // One day at 1200 and six at 0: mean = 1200/7, variance = ((1200 − m)² + 6m²) / 7.
    const mean = 1200 / 7;
    const sd = Math.sqrt(((1200 - mean) ** 2 + 6 * mean ** 2) / 7);
    expect(w.mean).toBeCloseTo(mean, 10);
    expect(w.sd).toBeCloseTo(sd, 10);
    expect(w.monotony).toBeCloseTo(mean / sd, 10);
    expect(w.strain).toBeCloseTo(1200 * (mean / sd), 10);
    // One hard day in an otherwise empty week is the opposite of monotonous.
    expect(w.monotony!).toBeLessThan(MONOTONY_HIGH);
  });

  it('splits a week of six days at 100 and one at 140 into mean 105.71, SD 14.00, monotony 7.55', () => {
    // What the load-monotony rule fires on: mean 740/7 = 105.71; variance = (6 × 5.71² + 34.29²) / 7 = 195.92; SD 14.00.
    const loads: DailyLoad[] = [{ date: end, load: 140 }, ...[1, 2, 3, 4, 5, 6].map((d) => ({ date: addDays(end, -d), load: 100 }))];
    const w = weekLoad(loads, end)!;
    expect(w.total).toBe(740);
    expect(w.daysWithLoad).toBe(7);
    expect(w.mean).toBeCloseTo(740 / 7, 10);
    expect(w.sd).toBeCloseTo(Math.sqrt((6 * (100 - 740 / 7) ** 2 + (140 - 740 / 7) ** 2) / 7), 10);
    expect(w.monotony).toBeCloseTo(7.55, 2);
    expect(w.monotony!).toBeGreaterThan(MONOTONY_HIGH);
  });

  it('has no monotony when every day is the same (SD 0), and nothing at all without a load', () => {
    const flat = weekLoad(days(Array(7).fill(100)), end)!;
    expect(flat).toMatchObject({ total: 700, mean: 100, sd: 0, monotony: null, strain: null, daysWithLoad: 7 });
    expect(weekLoad([], end)).toBeNull();
    // Load outside the window is not part of the week.
    expect(weekLoad([{ date: addDays(end, 1), load: 500 }, { date: addDays(end, -7), load: 500 }], end)).toBeNull();
  });

  it('adds a day’s sessions up and takes the window length it is given', () => {
    const two: DailyLoad[] = [{ date: end, load: 300 }, { date: end, load: 200 }];
    expect(weekLoad(two, end)!.total).toBe(500);
    expect(weekLoad(two, end, 3)!.from).toBe(addDays(end, -2));
    expect(weekLoad(two, end)!.mean).toBeCloseTo(500 / 7, 10);
    expect(weekLoad(two, 'not-a-date')).toBeNull();
  });
});

describe('rpeCoverage (how many of the week’s days have a session RPE logged)', () => {
  const end = addDays(start, 6);

  it('counts the days with an entry and names the missing ones, oldest first', () => {
    const logs: DailyLoad[] = [
      { date: addDays(end, -6), load: 400 },
      { date: addDays(end, -3), load: 300 },
    ];
    const c = rpeCoverage(logs, end);
    expect(c).toEqual({
      from: addDays(end, -6),
      to: end,
      days: 7,
      logged: 2,
      missing: [addDays(end, -5), addDays(end, -4), addDays(end, -2), addDays(end, -1), end],
    });
  });

  it('counts an RPE of 0 (a rest day logged as such) as logged', () => {
    const c = rpeCoverage([{ date: end, load: 0 }], end);
    expect(c.logged).toBe(1);
    expect(c.missing).not.toContain(end);
  });

  it('counts nothing and misses every day without any record', () => {
    expect(rpeCoverage([], end)).toMatchObject({ days: 7, logged: 0, missing: expect.arrayContaining([end, addDays(end, -6)]) });
    expect(rpeCoverage([], end).missing).toHaveLength(7);
    // Today is not in the window: the week ends yesterday.
    expect(rpeCoverage([{ date: addDays(end, 1), load: 500 }], end).logged).toBe(0);
  });
});

describe('jumpLoads', () => {
  it('counts ticked jump sets (single-leg twice) and jump-test attempts per day', () => {
    const ex = (code: string) => exerciseIn(BLOCK_PLAN_CODE, code);
    expect(ex('single_leg_hop')).toMatchObject({ perSide: true, kind: 'reactive' });
    const sets = [
      { date: '2026-11-02', reps: 15, exercise: ex('pogo') },
      { date: '2026-11-02', reps: 5, exercise: ex('single_leg_hop') },
      { date: '2026-11-02', reps: 5, exercise: ex('back_squat') },
      { date: '2026-11-04', reps: 3, exercise: ex('approach_jump') },
      { date: '2026-11-04', reps: 3, exercise: undefined }, // no longer in any template
    ];
    expect(jumpLoads(sets, [{ date: '2026-11-02', jumps: 3 }, { date: '2026-11-03', jumps: 6 }])).toEqual([
      { date: '2026-11-02', load: 15 + 10 + 3 },
      { date: '2026-11-03', load: 6 },
      { date: '2026-11-04', load: 3 },
    ]);
  });
});
