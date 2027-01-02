import { dateToDayNum } from '../dates';
import {
  adjustForInjury,
  createInjuryIndex,
  DEFAULT_JUMP_LEVEL,
  entryLight,
  injuryCode,
  injurySeries,
  injurySiteOf,
  injuryStatus,
  JUMP_GUIDE,
  jumpCap,
  jumpFloor,
  jumpLevelFor,
  jumpLevelOf,
  JUMP_WARN,
  jumpVolumeNote,
  lowerJumpLevel,
  painProblem,
  PAIN_LIMIT,
  PAIN_OK,
  PAIN_STOP,
  type InjuryEntry,
  type InjuryImpact,
} from '../injury';
import type { SessionTemplate } from '../plan';

const s = (date: string, pain: number, impact: InjuryImpact = 0, site: InjuryEntry['site'] = 'knee'): InjuryEntry => ({ date, kind: 'session', site, pain, impact, onset: 'overuse' });
const m = (date: string, pain: number, impact: InjuryImpact = 0, site: InjuryEntry['site'] = 'knee'): InjuryEntry => ({ date, kind: 'morning', site, pain, impact, onset: 'overuse' });

describe('entryLight (pain-monitoring model, Silbernagel 2007; OSTRC impact, Clarsen 2013)', () => {
  it('uses the model’s pain lines: up to 2 is fine, up to 5 acceptable, 7 or more stops', () => {
    expect([PAIN_OK, PAIN_LIMIT, PAIN_STOP]).toEqual([2, 5, 7]);
    expect(entryLight({ pain: 2, impact: 0 })).toBe('green');
    expect(entryLight({ pain: 4, impact: 0 })).toBe('yellow');
    expect(entryLight({ pain: 6, impact: 0 })).toBe('red');
    expect(entryLight({ pain: 7, impact: 0 })).toBe('stop');
  });

  it('lets the impact on training set the light as well: 2 needs a cut, 3 stops', () => {
    expect(entryLight({ pain: 0, impact: 1 })).toBe('yellow');
    expect(entryLight({ pain: 0, impact: 2 })).toBe('red');
    expect(entryLight({ pain: 0, impact: 3 })).toBe('stop');
  });
});

describe('injuryStatus', () => {
  it('is green with little pain in training and the next morning no worse than before', () => {
    expect(injuryStatus([m('2026-11-02', 1), s('2026-11-02', 2), m('2026-11-03', 1)], '2026-11-03')).toMatchObject({ light: 'green', reasons: [] });
  });

  it('is yellow at 4 in training when the next morning is back where it was', () => {
    const r = injuryStatus([m('2026-11-02', 1), s('2026-11-02', 4), m('2026-11-03', 1)], '2026-11-03')!;
    expect(r.light).toBe('yellow');
    expect(r.reasons).toEqual(['膝 / 髌腱：4 分，不影响训练']);
  });

  it('is red above 5 in training, or when the next morning is worse than the one before', () => {
    const r = injuryStatus([s('2026-11-02', 6)], '2026-11-03')!;
    expect(r.light).toBe('red');
    expect(r.reasons[0]).toContain('膝 / 髌腱：6 分，不影响训练；这次跳跃减半，不做跳深');
    expect(injuryStatus([m('2026-11-02', 1), s('2026-11-02', 3), m('2026-11-03', 3)], '2026-11-03')!.light).toBe('red');
  });

  it('counts an impact of 1 as a yellow light, not a red one', () => {
    const r = injuryStatus([s('2026-11-02', 1, 1)], '2026-11-03')!;
    expect(r.light).toBe('yellow');
    expect(r.reasons[0]).toContain('有点影响，能照常练');
  });

  it('only reads training before the day, so today’s own session does not change today’s plan', () => {
    expect(injuryStatus([s('2026-11-03', 6)], '2026-11-03')).toBeNull();
  });

  it('stops after two reds in a row, any 7, or an impact that stops training', () => {
    const stop = '这个部位先不加负荷，找康复师或医生看一下；App 不做医疗判断';
    expect(injuryStatus([s('2026-10-30', 6), s('2026-11-02', 6)], '2026-11-03')!.light).toBe('stop');
    const r = injuryStatus([s('2026-11-02', 7)], '2026-11-03')!;
    expect(r.light).toBe('stop');
    expect(r.reasons[0]).toContain(stop);
    expect(injuryStatus([s('2026-11-02', 0, 3)], '2026-11-03')!.light).toBe('stop');
    expect(injuryStatus([s('2026-11-02', 1), m('2026-11-03', 8)], '2026-11-03')!.light).toBe('stop');
    // One red, then a green session: carry on.
    expect(injuryStatus([s('2026-10-30', 6), s('2026-11-02', 1)], '2026-11-03')!.light).toBe('green');
  });
});

describe('injuryStatus over the window and the sites', () => {
  it('is red when the next morning is above 5 even with no morning before training to compare with', () => {
    expect(injuryStatus([s('2026-11-02', 3), m('2026-11-03', 6)], '2026-11-03')!.light).toBe('red');
    expect(injuryStatus([s('2026-11-02', 1), m('2026-11-03', 6)], '2026-11-03')!.light).toBe('red');
    // Up to 5 the next morning is still within what the model accepts.
    expect(injuryStatus([s('2026-11-02', 1), m('2026-11-03', 5)], '2026-11-03')!.light).toBe('green');
  });

  it('reads only the last 7 days, so an old record stops hanging over training', () => {
    expect(injuryStatus([s('2026-11-04', 4)], '2026-11-11')!.light).toBe('yellow');
    expect(injuryStatus([s('2026-11-04', 4)], '2026-11-12')).toBeNull();
    expect(injuryStatus([s('2026-11-04', 4)], '2026-11-23')).toBeNull();
  });

  it('keeps an upper-body record without cutting jumps', () => {
    const r = injuryStatus([s('2026-11-02', 8, 3, 'shoulder')], '2026-11-03')!;
    expect(r.light).toBe('green');
    expect(r.reasons[0]).toContain('肩：8 分');
  });

  it('takes the worst lower-limb site as the day’s light', () => {
    const r = injuryStatus([s('2026-11-02', 1, 0, 'knee'), s('2026-11-02', 6, 0, 'achilles')], '2026-11-03')!;
    expect(r.light).toBe('red');
    expect(r.reasons).toHaveLength(1);
    expect(r.reasons[0]).toContain('跟腱：6 分');
  });

  it('is null with nothing recorded', () => {
    expect(injuryStatus([], '2026-11-03')).toBeNull();
  });

  it('is bad on a day only when jumps are cut (red or stop)', () => {
    expect(createInjuryIndex([s('2026-11-02', 6)]).isBadOnDay(dateToDayNum('2026-11-03'))).toBe(true);
    expect(createInjuryIndex([s('2026-11-02', 4)]).isBadOnDay(dateToDayNum('2026-11-03'))).toBe(false);
    expect(createInjuryIndex([s('2026-11-02', 6)]).isBadOnDay(dateToDayNum('2026-12-03'))).toBe(false);
  });
});

describe('adjustForInjury', () => {
  const session: SessionTemplate = {
    code: 'R1',
    name: '跳深',
    focus: '',
    items: [
      { code: 'depth_jump', name: '跳深', kind: 'reactive', sets: 4, reps: 5, intense: true },
      { code: 'pogo', name: '踝跳', kind: 'reactive', sets: 3, reps: 15 },
      { code: 'approach_jump', name: '助跑摸高', kind: 'transfer', sets: 5, reps: 3, jump: true },
      { code: 'back_squat', name: '深蹲', kind: 'strength', sets: 3, reps: 5 },
    ],
  };

  it('halves the jumps and drops depth jumps on red', () => {
    const r = adjustForInjury(session, 'red');
    expect(r.session.items.map((p) => [p.code, p.sets])).toEqual([
      ['pogo', 2],
      ['approach_jump', 3],
      ['back_squat', 3],
    ]);
    expect(r.adjustments).toEqual([
      { code: 'depth_jump', name: '跳深', change: '今天取消', cause: 'injury' },
      { code: 'pogo', name: '踝跳', change: '3 组 → 2 组', cause: 'injury' },
      { code: 'approach_jump', name: '助跑摸高', change: '5 组 → 3 组', cause: 'injury' },
    ]);
  });

  it('takes every jump out on stop, and changes nothing on green or yellow', () => {
    expect(adjustForInjury(session, 'stop').session.items.map((p) => p.code)).toEqual(['back_squat']);
    expect(adjustForInjury(session, 'yellow')).toEqual({ session, adjustments: [] });
    expect(adjustForInjury(session, null)).toEqual({ session, adjustments: [] });
  });
});

describe('jumpVolumeNote (NSCA table 19.6 per-session contacts, by the athlete’s level)', () => {
  it('reads the level’s row of the guide, intermediate until the athlete picks one', () => {
    expect(JUMP_WARN).toBe(140);
    expect(JUMP_GUIDE).toEqual({ beginner: [80, 100], intermediate: [100, 120], advanced: [120, 140] });
    expect([jumpCap('beginner'), jumpCap('intermediate'), jumpCap('advanced')]).toEqual([100, 120, 140]);
    expect([jumpFloor('beginner'), jumpFloor('intermediate'), jumpFloor('advanced')]).toEqual([80, 100, 120]);
    // The same 96 jumps: fine for an intermediate athlete, over the beginner cap.
    expect(jumpVolumeNote(96)).toEqual({ text: '今天跳了 96 次（中级每节参考 100–120 次）', warn: false });
    expect(jumpVolumeNote(96, 'beginner')).toEqual({ text: '今天跳了 96 次（初级每节参考 80–100 次）', warn: false });
    expect(jumpVolumeNote(150, 'advanced')).toEqual({ text: '今天跳了 150 次，超过高级每节参考上限 140 次：下次少跳一些', warn: true });
    expect(jumpVolumeNote(150)).toEqual({ text: '今天跳了 150 次，超过中级每节参考上限 120 次：下次少跳一些', warn: true });
  });

  it('stores the level on the athlete row and reads an empty or odd value as intermediate', () => {
    expect(DEFAULT_JUMP_LEVEL).toBe('intermediate');
    expect(jumpLevelOf(null)).toBe('intermediate');
    expect(jumpLevelOf(undefined)).toBe('intermediate');
    expect(jumpLevelOf('')).toBe('intermediate');
    expect(jumpLevelOf('pro')).toBe('intermediate');
    expect(jumpLevelOf('beginner')).toBe('beginner');
    expect(jumpLevelOf('advanced')).toBe('advanced');
  });

  it('drops one level on a sore lower limb, and only then', () => {
    expect(lowerJumpLevel('advanced')).toBe('intermediate');
    expect(lowerJumpLevel('intermediate')).toBe('beginner');
    expect(lowerJumpLevel('beginner')).toBe('beginner');
    // Pain 6 on the knee yesterday: today's light is red, so the level below is read.
    const sore = injuryStatus([s('2026-11-01', 6)], '2026-11-02');
    expect(sore!.light).toBe('red');
    expect(jumpLevelFor('intermediate', sore)).toBe('beginner');
    expect(jumpLevelFor('intermediate', null)).toBe('intermediate');
    // Pain 1 is green: the athlete's own row stands.
    expect(jumpLevelFor('intermediate', injuryStatus([s('2026-11-01', 1)], '2026-11-02'))).toBe('intermediate');
  });
});

describe('painProblem', () => {
  it('takes whole numbers 0–10', () => {
    expect(painProblem(0)).toBeNull();
    expect(painProblem(10)).toBeNull();
    expect(painProblem(11)).not.toBeNull();
    expect(painProblem(2.5)).not.toBeNull();
  });
});

describe('injurySeries (伤病走势)', () => {
  it('gives every site its records oldest first, the newest site first, with the numbers read off them', () => {
    const series = injurySeries([
      s('2026-12-10', 3),
      s('2026-11-27', 6),
      m('2026-11-28', 4),
      s('2026-12-01', 2, 1, 'ankle'),
      m('2026-11-27', 7), // the morning before the session logged that day
    ]);
    // Knee was recorded most recently, so it comes first; ankle after it.
    expect(series.map((x) => x.site)).toEqual(['knee', 'ankle']);
    const knee = series[0];
    // Oldest first; the morning and the session of one day read as session → morning.
    expect(knee.points.map((p) => [p.date, p.kind, p.pain])).toEqual([
      ['2026-11-27', 'session', 6],
      ['2026-11-27', 'morning', 7],
      ['2026-11-28', 'morning', 4],
      ['2026-12-10', 'session', 3],
    ]);
    expect(knee).toMatchObject({
      name: '膝 / 髌腱',
      count: 4,
      firstDate: '2026-11-27',
      lastDate: '2026-12-10',
      lastPain: 3,
      maxPain: 7,
    });
    const ankle = series[1];
    expect(ankle).toMatchObject({ site: 'ankle', count: 1, lastPain: 2, maxPain: 2 });
    // The onset and the impact travel with the point, for the list under the curve.
    expect(ankle.points[0]).toMatchObject({ impact: 1, onset: 'overuse' });
  });

  it('has nothing to draw without records', () => {
    expect(injurySeries([])).toEqual([]);
  });
});

describe('injury history codes', () => {
  it('names a site’s curve injury:<site>, and only real sites', () => {
    expect(injuryCode('knee')).toBe('injury:knee');
    expect(injurySiteOf('injury:knee')).toBe('knee');
    expect(injurySiteOf('injury:low_back')).toBe('low_back');
    expect(injurySiteOf('injury:nope')).toBeNull();
    expect(injurySiteOf('bt_dsi')).toBeNull();
    expect(injurySiteOf('injury:')).toBeNull();
  });
});

