import { setLang } from '@/i18n';

import { REACH_METRICS, REACH_RANGE, REACH_TESTS, reachEntries, reachGain, reachMetric, reachNote, reachProblem, reachSeries } from '../reach';

afterEach(() => setLang('zh'));

describe('session touch heights by run-up (原地 · 一步 · 两步 · 三步)', () => {
  it('lists the four tests in run-up order', () => {
    expect(REACH_TESTS.map((t) => t.name)).toEqual(['原地摸高', '一步助跑摸高', '两步助跑摸高', '三步助跑摸高']);
    // Same scale as the approach touch (APPROACH_TOUCH.range): cm read off a wall or the backboard.
    expect(REACH_RANGE).toEqual([150, 420]);
  });

  it('rejects a touch height nobody reaches', () => {
    expect(reachProblem(318)).toBeNull();
    expect(reachProblem(150)).toBeNull();
    expect(reachProblem(420)).toBeNull();
    expect(reachProblem(149.9)).toBe('摸高一般在 150–420 cm，检查一下输入');
    expect(reachProblem(421)).toBe('摸高一般在 150–420 cm，检查一下输入');
    expect(reachProblem(Number.NaN)).toBe('摸高一般在 150–420 cm，检查一下输入');
  });

  it('reads back only the heights that were given, in run-up order', () => {
    expect(reachEntries({ step3: 330, stand: 318 })).toEqual([
      { key: 'stand', name: '原地摸高', value: 318 },
      { key: 'step3', name: '三步助跑摸高', value: 330 },
    ]);
    expect(reachEntries({ step2: Number.NaN })).toEqual([]);
    expect(reachEntries(null)).toEqual([]);
    expect(reachEntries({})).toEqual([]);
  });

  it('says how much the run-up adds: the best touch minus the standing one', () => {
    expect(reachGain({ stand: 318, step1: 322, step2: 326, step3: 330 })).toBe(12);
    expect(reachGain({ stand: 318, step3: 330 })).toBe(12);
    expect(reachGain({ stand: 320, step1: 316 })).toBe(-4);
    // Both ends of the comparison are needed: standing only, or no standing touch at all.
    expect(reachGain({ stand: 318 })).toBeNull();
    expect(reachGain({ step1: 322, step3: 330 })).toBeNull();
    expect(reachGain(null)).toBeNull();
  });

  it('says the gain the way the session card puts it', () => {
    // 318 cm standing, 330 cm off three steps: 12 cm of run-up.
    expect(reachNote({ stand: 318, step1: 322, step2: 326, step3: 330 })).toBe('助跑加成 12.0 cm：最好的一次比原地高');
    expect(reachNote({ stand: 318, step1: 318 })).toBe('助跑和原地摸得一样高');
    expect(reachNote({ stand: 320, step1: 316 })).toBe('最好的一次比原地还低 4.0 cm');
    expect(reachNote({ stand: 318 })).toBeNull();
    expect(reachNote(null)).toBeNull();
  });

  it('puts each run-up in 历史 under its own code, on the same cm scale', () => {
    expect(REACH_METRICS.map((m) => m.code)).toEqual(['reach_stand', 'reach_step1', 'reach_step2', 'reach_step3']);
    expect(REACH_METRICS.map((m) => m.name)).toEqual(['原地摸高', '一步助跑摸高', '两步助跑摸高', '三步助跑摸高']);
    // The short label a day's card prints, and the cm scale the four share.
    expect(REACH_TESTS.map((t) => t.short)).toEqual(['原地', '一步', '两步', '三步']);
    expect(REACH_METRICS.every((m) => m.unit === 'cm' && m.decimals === 1)).toBe(true);
    expect(reachMetric('reach_step2')?.key).toBe('step2');
    expect(reachMetric('approach_touch')).toBeNull();
  });

  it('translates the names and the short labels with the app language', () => {
    setLang('en');
    expect(REACH_METRICS.map((m) => m.name)).toEqual(['Standing touch', 'One-step approach touch', 'Two-step approach touch', 'Three-step approach touch']);
    expect(REACH_TESTS.map((t) => t.short)).toEqual(['Standing', '1 step', '2 steps', '3 steps']);
  });

  it('gives one run-up day by day, leaving out the days it was not measured', () => {
    const days = [
      { date: '2026-10-19', reach: { stand: 318, step1: 322 } },
      { date: '2026-10-21', reach: { step2: 326 } },
      { date: '2026-10-23', reach: { stand: 320, step3: 330 } },
    ];
    expect(reachSeries(days, 'stand')).toEqual([
      { date: '2026-10-19', value: 318 },
      { date: '2026-10-23', value: 320 },
    ]);
    expect(reachSeries(days, 'step3')).toEqual([{ date: '2026-10-23', value: 330 }]);
    expect(reachSeries([], 'step2')).toEqual([]);
  });
});
