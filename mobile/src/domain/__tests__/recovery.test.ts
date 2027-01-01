import { addDays, dateToDayNum } from '../dates';
import { dayReadiness, fatigueStreak } from '../readiness';
import { baseline, createRecoveryIndex, LOW_SLEEP_SCORE, readRecovery, SHORT_SLEEP_H, SLEEP_DEBT_LOOKBACK, SLEEP_DEBT_NIGHTS, VERY_LOW_SLEEP_SCORE, VERY_SHORT_SLEEP_H, type RecoveryDay } from '../recovery';

const day = (date: string, v: Partial<RecoveryDay>): RecoveryDay => ({ date, sleep: null, sleepScore: null, ...v });
const TODAY = '2026-10-20';
// A steady week: 7.1–8.0 hours a night (mean 7.57, SD 0.35) and scores 72–82 (mean 77.3, SD 3.5).
const SLEEPS = [7.2, 7.9, 7.6, 7.4, 8, 7.1, 7.8];
const SCORES = [74, 80, 78, 76, 82, 72, 79];
const week = SLEEPS.map((sleep, i) => day(addDays(TODAY, i - 7), { sleep, sleepScore: SCORES[i] }));

describe('baseline', () => {
  it('is the previous 7 days, and needs at least 3', () => {
    const b = baseline(week, 'sleep', TODAY)!;
    expect(b.n).toBe(7);
    expect(b.mean).toBeCloseTo(7.57, 2);
    expect(b.low).toBeCloseTo(7.22, 2);
    expect(b.high).toBeCloseTo(7.92, 2);
    expect(baseline(week.slice(-2), 'sleep', TODAY)).toBeNull();
  });
});

describe('readRecovery', () => {
  it('is good on a night inside both usual ranges', () => {
    const r = readRecovery([...week, day(TODAY, { sleep: 7.5, sleepScore: 78 })], TODAY);
    expect(r.status).toBe('good');
    expect(r.warnings).toEqual([]);
    expect(r.reasons.join(' ')).toContain('范围内');
  });

  it('takes a night under six hours as one warning', () => {
    const r = readRecovery([...week, day(TODAY, { sleep: 5.5, sleepScore: 78 })], TODAY);
    expect(r.status).toBe('fair');
    expect(r.warnings[0]).toContain(`5.5 小时，少于 ${SHORT_SLEEP_H} 小时`);
  });

  it('takes a short night and a low score together as poor', () => {
    const r = readRecovery([...week, day(TODAY, { sleep: 5.5, sleepScore: 55 })], TODAY);
    expect(r.status).toBe('poor');
    expect(r.warnings).toHaveLength(2);
    expect(r.warnings[1]).toContain(`睡眠分数 55，低于 ${LOW_SLEEP_SCORE}`);
  });

  it('flags a night under your own usual hours', () => {
    // 7.0 h is above the six-hour floor but under the week's 7.22 h low edge.
    const r = readRecovery([...week, day(TODAY, { sleep: 7, sleepScore: 78 })], TODAY);
    expect(r.status).toBe('fair');
    expect(r.warnings[0]).toContain('少于你近 7 天的 7.2–7.9 小时');
  });

  it('flags a score under your own usual range', () => {
    const r = readRecovery([...week, day(TODAY, { sleep: 7.5, sleepScore: 71 })], TODAY);
    expect(r.status).toBe('fair');
    expect(r.warnings[0]).toContain('睡眠分数 71，低于你近 7 天的 74–81');
  });

  it('flags a low score on its own before there is a week to compare with', () => {
    expect(readRecovery([day(TODAY, { sleepScore: 52 })], TODAY).status).toBe('fair');
    expect(readRecovery([day(TODAY, { sleep: 5, sleepScore: 52 })], TODAY).status).toBe('poor');
  });

  it('is unknown without last night’s numbers', () => {
    expect(readRecovery(week, TODAY).status).toBe('unknown');
    expect(readRecovery([day(TODAY, {})], TODAY).status).toBe('unknown');
  });

  it('takes a very short night as poor on its own, whatever the score', () => {
    const r = readRecovery([...week, day(TODAY, { sleep: 4.5, sleepScore: 78 })], TODAY);
    expect(r.status).toBe('poor');
    expect(r.warnings[0]).toContain(`只睡了 4.5 小时，少于 ${VERY_SHORT_SLEEP_H} 小时`);
    expect(r.debtNights).toBe(1);
  });

  it('takes a very low score as poor on its own, whatever the hours', () => {
    const r = readRecovery([...week, day(TODAY, { sleep: 7.5, sleepScore: 45 })], TODAY);
    expect(r.status).toBe('poor');
    expect(r.warnings[0]).toContain(`睡眠分数 45，低于 ${VERY_LOW_SLEEP_SCORE}`);
  });

  it('counts short nights up as a sleep debt, even after one long night', () => {
    // Two short nights, then a good one: the debt is still there (Mah 2011).
    const days = [
      ...week.slice(0, 5),
      day(addDays(TODAY, -2), { sleep: 5.2, sleepScore: 55 }),
      day(addDays(TODAY, -1), { sleep: 5.4, sleepScore: 58 }),
      day(TODAY, { sleep: 7.5, sleepScore: 78 }),
    ];
    const r = readRecovery(days, TODAY);
    expect(r.status).toBe('poor');
    expect(r.debtNights).toBe(SLEEP_DEBT_NIGHTS);
    expect(r.warnings.join(' ')).toContain(`最近 ${SLEEP_DEBT_LOOKBACK} 晚有 ${SLEEP_DEBT_NIGHTS} 晚没睡够`);
    // One short night alone is not a debt.
    expect(readRecovery([...week, day(TODAY, { sleep: 5.5, sleepScore: 78 })], TODAY).debtNights).toBe(1);
  });

  it('reads last night’s own numbers out for the advice to name', () => {
    const r = readRecovery([...week, day(TODAY, { sleep: 6.5, sleepScore: 71 })], TODAY);
    expect(r.lastNight).toEqual({ sleep: 6.5, sleepScore: 71 });
    expect(readRecovery(week, TODAY).lastNight).toEqual({ sleep: null, sleepScore: null });
  });
});

describe('createRecoveryIndex', () => {
  it('reads the same status as readRecovery on every day of the log', () => {
    const sleeps = [7.4, 5.5, 7.8, 6.9, 5.2, 7.6, 8, 5.4, 5.1, 7.7];
    const scores = [76, 70, 80, 74, 58, 78, 82, 61, 52, 79];
    const days = sleeps.map((sleep, i) => day(addDays(TODAY, i - sleeps.length + 1), { sleep, sleepScore: scores[i] }));
    const index = createRecoveryIndex(days);
    for (const d of days) expect(index.statusOnDay(dateToDayNum(d.date))).toBe(readRecovery(days, d.date).status);
    expect(index.statusOnDay(dateToDayNum(addDays(TODAY, 5)))).toBe('unknown');
  });
});

describe('dayReadiness', () => {
  const cmj = [3, 2, 1].map((d, i) => ({ started_at: new Date(2026, 9, 20 - d, 9).toISOString(), best: [40, 41, 40.5][i] }));

  it('is fatigued on poor sleep even when CMJ is fine', () => {
    const r = dayReadiness([...cmj, { started_at: new Date(2026, 9, 20, 9).toISOString(), best: 40.6 }], [...week, day(TODAY, { sleep: 5, sleepScore: 55 })], TODAY);
    expect(r.readiness).toBe('fatigued');
    expect(r.signals).toHaveLength(2);
    expect(r.signals[0]).toContain('昨晚睡了 5.0 小时');
  });

  it('lists both signals when CMJ is down too', () => {
    const r = dayReadiness([...cmj, { started_at: new Date(2026, 9, 20, 9).toISOString(), best: 37 }], [...week, day(TODAY, { sleep: 5, sleepScore: 55 })], TODAY);
    expect(r.signals).toHaveLength(3);
    expect(r.signals[0].slice(0, 3)).toBe('CMJ');
    expect(r.signals[1]).toContain('昨晚睡了');
  });

  it('is ready on good sleep alone, unknown with nothing', () => {
    expect(dayReadiness([], [...week, day(TODAY, { sleep: 7.5, sleepScore: 78 })], TODAY).readiness).toBe('ready');
    expect(dayReadiness([], [], TODAY).readiness).toBe('unknown');
  });
});

describe('fatigueStreak', () => {
  it('counts fatigued readings in a row, skipping days without data', () => {
    const tired = [day(addDays(TODAY, -3), { sleep: 5, sleepScore: 55 }), day(addDays(TODAY, -1), { sleep: 5.2, sleepScore: 56 }), day(TODAY, { sleep: 5.1, sleepScore: 54 })];
    const base = week.map((d) => ({ ...d, date: addDays(d.date, -4) })); // baseline before the tired days
    expect(fatigueStreak([], [...base, ...tired], TODAY)).toBe(3);
    expect(fatigueStreak([], [...base, ...tired.slice(0, 2), day(TODAY, { sleep: 7.5, sleepScore: 78 })], TODAY)).toBe(0);
  });
});
