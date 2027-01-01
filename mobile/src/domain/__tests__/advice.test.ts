import { sessionAdvice, type AdviceInput } from '../advice';
import { addDays } from '../dates';
import type { InjuryEntry } from '../injury';
import { injuryStatus } from '../injury';
import type { RecoveryDay } from '../recovery';
import type { DayReadiness } from '../readiness';
import { dayReadiness } from '../readiness';

const TODAY = '2026-11-02';
const week = (sleep: number, score: number): RecoveryDay[] =>
  [1, 2, 3, 4, 5, 6, 7].map((i) => ({ date: addDays(TODAY, -i), sleep: 7.5, sleepScore: 78 })).concat([{ date: TODAY, sleep, sleepScore: score }]);

const readiness = (days: RecoveryDay[], cmjToday: number | null = null, dropPct = 0): DayReadiness & { streak?: number } => ({
  ...dayReadiness(
    cmjToday == null ? [] : [3, 2, 1].map((d) => ({ started_at: new Date(2026, 10, 2 - d).toISOString(), best: 40 })).concat([{ started_at: new Date(2026, 10, 2).toISOString(), best: cmjToday }]),
    days,
    TODAY,
  ),
  streak: 0,
});

const base: AdviceInput = {
  readiness: readiness(week(7.5, 78)),
  injury: null,
  loads: [],
  deloadWeek: false,
  daysToGoal: null,
};

const levels = (input: AdviceInput) => sessionAdvice(input).map((i) => i.level);
const joined = (input: AdviceInput) => sessionAdvice(input).map((i) => i.text).join('\n');

describe('sessionAdvice', () => {
  it('says the day is normal when nothing flags', () => {
    expect(levels(base)).toEqual(['good']);
    expect(joined(base)).toContain('准备度正常');
  });

  it('says a deload week is trained light and warns when fatigue is stacking up', () => {
    expect(joined({ ...base, deloadWeek: true })).toContain('本周是减载周');
    const streak = { ...base, readiness: { ...base.readiness, streak: 3 } };
    expect(sessionAdvice(streak).some((i) => i.level === 'warn' && i.text.includes('这周考虑按减载周练'))).toBe(true);
  });

  it('carries the sleep warnings and asks for last night’s numbers when they are missing', () => {
    const poor = { ...base, readiness: readiness(week(5, 55)) };
    expect(sessionAdvice(poor).some((i) => i.level === 'warn' && i.text.includes('昨晚睡了 5.0 小时'))).toBe(true);
    const none = { ...base, readiness: readiness([]) };
    expect(joined(none)).toContain('昨晚睡眠还没记');
  });

  it('carries the load lines, the injury lines and the taper note', () => {
    const injuries: InjuryEntry[] = [{ date: addDays(TODAY, -1), kind: 'session', site: 'knee', pain: 6, impact: 0, onset: 'overuse' }];
    const input: AdviceInput = {
      ...base,
      injury: injuryStatus(injuries, TODAY),
      loads: [{ text: '整体负荷：这周比你习惯的高 60%', high: true }],
      daysToGoal: 7,
    };
    const items = sessionAdvice(input);
    expect(items.some((i) => i.level === 'warn' && i.text.includes('整体负荷'))).toBe(true);
    expect(items.some((i) => i.level === 'warn' && i.text.includes('膝 / 髌腱：6 分'))).toBe(true);
    expect(items.some((i) => i.text.includes('离目标日还有 7 天'))).toBe(true);
  });

  it('flags a CMJ drop as fatigue only past the threshold', () => {
    const small = { ...base, readiness: readiness(week(7.5, 78), 39, 0.02) };
    expect(sessionAdvice(small).filter((i) => i.text.includes('CMJ 比近期均值低')).map((i) => i.level)).toEqual(['info']);
    const big = { ...base, readiness: readiness(week(7.5, 78), 34, 0.2) };
    expect(sessionAdvice(big).filter((i) => i.text.includes('CMJ 比近期均值低')).map((i) => i.level)).toEqual(['warn']);
  });
});
