import { REACH_RANGE, REACH_TESTS, reachEntries, reachGain, reachNote, reachProblem } from '../reach';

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
});
