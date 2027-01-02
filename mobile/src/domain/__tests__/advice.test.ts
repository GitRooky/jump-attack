import { sessionAdvice, toFacts, type AdviceInput } from '../advice';
import { addDays } from '../dates';
import type { InjuryEntry } from '../injury';
import { injuryStatus } from '../injury';
import type { DailyLoad } from '../load';
import type { DayReadiness } from '../readiness';
import { dayReadiness } from '../readiness';
import type { RecoveryDay } from '../recovery';

const TODAY = '2026-11-02';
const week = (sleep: number, score: number): RecoveryDay[] =>
  [1, 2, 3, 4, 5, 6, 7].map((i) => ({ date: addDays(TODAY, -i), sleep: 7.5, sleepScore: 78 })).concat([{ date: TODAY, sleep, sleepScore: score }]);

const readiness = (days: RecoveryDay[], cmjToday: number | null = null): DayReadiness & { streak?: number } => ({
  ...dayReadiness(
    cmjToday == null ? [] : [3, 2, 1].map((d) => ({ started_at: new Date(2026, 10, 2 - d).toISOString(), best: 40 })).concat([{ started_at: new Date(2026, 10, 2).toISOString(), best: cmjToday }]),
    days,
    TODAY,
  ),
  streak: 0,
});

/** Forty days of usual load, the last `hot` days at `last`. */
const loadDays = (last: number, hot: number): DailyLoad[] => {
  const out: DailyLoad[] = [];
  for (let i = 39; i >= 0; i--) out.push({ date: addDays(TODAY, -i), load: i < hot ? last : 100 });
  return out;
};

const base: AdviceInput = {
  today: TODAY,
  readiness: readiness(week(7.5, 78)),
  injury: null,
  loads: [],
  deloadWeek: false,
  daysToGoal: null,
};

const levels = (input: AdviceInput) => sessionAdvice(input).map((i) => i.level);
const joined = (input: AdviceInput) => sessionAdvice(input).map((i) => i.text).join('\n');

describe('sessionAdvice', () => {
  it('says the day is normal when nothing flags, with sleep named first', () => {
    expect(levels(base)).toEqual(['good', 'good']);
    expect(sessionAdvice(base).map((i) => i.id)).toEqual(['sleep-enough', 'ready']);
    expect(joined(base)).toContain('准备度正常');
  });

  it('hands the rules plain facts, with what the screen did not have left unknown', () => {
    expect(toFacts(base)).toMatchObject({ today: TODAY, plan: null, squatRatio: null, bodyMassKg: null, reach: [] });
    const withPlan: AdviceInput = { ...base, plan: { contacts: 40, depthJump: false }, reach: [{ date: TODAY, reach: { step3: 320 } }] };
    expect(toFacts(withPlan).plan).toEqual({ contacts: 40, depthJump: false });
    expect(toFacts(withPlan).reach).toHaveLength(1);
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
      loads: [{ key: 'session', name: '整体负荷', entries: loadDays(600, 5) }],
      daysToGoal: 7,
    };
    const items = sessionAdvice(input);
    expect(items.some((i) => i.level === 'warn' && i.text.includes('整体负荷'))).toBe(true);
    expect(items.some((i) => i.level === 'warn' && i.text.includes('膝 / 髌腱：6 分'))).toBe(true);
    expect(items.some((i) => i.text.includes('离目标日还有 7 天'))).toBe(true);
  });

  it('sums up every sore site in one short line each, the worst first', () => {
    const injuries: InjuryEntry[] = [
      { date: addDays(TODAY, -3), kind: 'session', site: 'ankle', pain: 1, impact: 0, onset: 'acute' },
      { date: addDays(TODAY, -2), kind: 'session', site: 'knee', pain: 8, impact: 3, onset: 'overuse' },
      { date: addDays(TODAY, -1), kind: 'session', site: 'calf', pain: 4, impact: 1, onset: 'overuse' },
      // An old one outside the week-long window: no line.
      { date: addDays(TODAY, -30), kind: 'session', site: 'hip', pain: 7, impact: 3, onset: 'overuse' },
    ];
    const lines = (entries: InjuryEntry[]) =>
      sessionAdvice({ ...base, injury: injuryStatus(entries, TODAY) })
        .filter((i) => i.id === 'injury')
        .map((i) => i.text);
    expect(lines(injuries)).toEqual([
      '膝 / 髌腱：8 分，先不加负荷，找康复师或医生看一下',
      '小腿：4 分，照常练，疼痛别超过 3 分',
      '踝：1 分，照常练',
    ]);
    // One sore site is enough: the same shape, one line.
    expect(lines([injuries[2]])).toEqual(['小腿：4 分，照常练，疼痛别超过 3 分']);
    // Nothing recorded inside the window: no injury line at all.
    expect(lines([injuries[3]])).toEqual([]);
  });

  it('flags a CMJ drop as fatigue only past the threshold', () => {
    const small = { ...base, readiness: readiness(week(7.5, 78), 39) };
    expect(sessionAdvice(small).filter((i) => i.text.includes('CMJ 比近期均值低')).map((i) => i.level)).toEqual(['info']);
    const big = { ...base, readiness: readiness(week(7.5, 78), 34) };
    expect(sessionAdvice(big).filter((i) => i.text.includes('CMJ 比近期均值低')).map((i) => i.level)).toEqual(['warn']);
  });

  it('reads today’s session and the touch heights when the screen passes them in', () => {
    const jumping: AdviceInput = { ...base, plan: { contacts: 40, depthJump: true }, squatRatio: 1.2 };
    expect(joined(jumping)).toContain('跳深先不做');
    const reach: AdviceInput = { ...base, reach: [{ date: addDays(TODAY, -2), reach: { stand: 300, step3: 301 } }] };
    expect(joined(reach)).toContain('助跑只多跳了 1.0 cm');
  });
});
