import { addDays } from '../dates';
import { ACWR_HIGH, acwrOn, type DailyLoad } from '../load';
import type { InjuryEntry } from '../injury';
import { injuryStatus } from '../injury';
import { dayReadiness } from '../readiness';
import type { RecoveryDay } from '../recovery';
import { lastJumpDaysAgo, RULES, reachDrop, reachRecords, runRules, type RuleFacts, type RuleId, type RuleLevel } from '../rules';

const TODAY = '2026-11-02';
const JUMP = '跳跃负荷';

/** A week of normal nights and last night as given. */
const week = (sleep: number, score: number): RecoveryDay[] =>
  [1, 2, 3, 4, 5, 6, 7].map((i) => ({ date: addDays(TODAY, -i), sleep: 7.5, sleepScore: 78 })).concat([{ date: TODAY, sleep, sleepScore: score }]);

/** Today's CMJ against three earlier 40 cm sessions: far enough below 40 flags fatigue. */
const cmj = (today: number) =>
  [3, 2, 1].map((d) => ({ started_at: new Date(2026, 10, 2 - d).toISOString(), best: 40 })).concat([{ started_at: new Date(2026, 10, 2).toISOString(), best: today }]);

const baseFacts = (over: Partial<RuleFacts> = {}): RuleFacts => ({
  today: TODAY,
  readiness: { ...dayReadiness([], week(7.5, 78), TODAY), streak: 0 },
  injury: null,
  loads: [],
  deloadWeek: false,
  daysToGoal: null,
  plan: null,
  jumpLevel: 'intermediate',
  squatRatio: null,
  bodyMassKg: null,
  reach: [],
  ...over,
});

/** A fresh device before any sync: nothing is known about the athlete. */
const freshDevice = (): RuleFacts => baseFacts({ readiness: { ...dayReadiness([], [], TODAY), streak: 0 } });

const ids = (f: RuleFacts) => runRules(f).map((i) => i.id);
const levelsOf = (f: RuleFacts, id: RuleId) => runRules(f).filter((i) => i.id === id).map((i) => i.level);
const textOf = (f: RuleFacts, id: RuleId) => runRules(f).filter((i) => i.id === id).map((i) => i.text).join('\n');

/** Forty days of usual load, the last `hot` days at `last`. */
const loadDays = (last: number, hot: number): DailyLoad[] => {
  const out: DailyLoad[] = [];
  for (let i = 39; i >= 0; i--) out.push({ date: addDays(TODAY, -i), load: i < hot ? last : 100 });
  return out;
};

const knee: InjuryEntry[] = [{ date: addDays(TODAY, -1), kind: 'session', site: 'knee', pain: 6, impact: 0, onset: 'overuse' }];

/** A week of normal nights but two short ones just before a well-slept last night: sleep debt, nothing else wrong. */
const debtWeek = (): RecoveryDay[] =>
  [1, 2, 3, 4, 5]
    .map((i) => ({ date: addDays(TODAY, -i), sleep: i <= 2 ? 5.2 : 7.5, sleepScore: i <= 2 ? 55 : 78 }))
    .concat([{ date: TODAY, sleep: 7.5, sleepScore: 78 }]);

/** One set of facts that fires each rule. */
const TRIGGERS: Record<RuleId, { facts: RuleFacts; level: RuleLevel }> = {
  'sleep-very-short': { facts: baseFacts({ readiness: { ...dayReadiness([], week(4.5, 45), TODAY), streak: 0 } }), level: 'warn' },
  'sleep-debt': { facts: baseFacts({ readiness: { ...dayReadiness([], debtWeek(), TODAY), streak: 0 } }), level: 'warn' },
  'sleep-enough': { facts: baseFacts(), level: 'good' },
  'deload-week': { facts: baseFacts({ deloadWeek: true }), level: 'info' },
  'fatigue-streak': { facts: baseFacts({ readiness: { ...baseFacts().readiness, streak: 3 } }), level: 'warn' },
  fatigued: { facts: baseFacts({ readiness: { ...dayReadiness(cmj(34), week(7.5, 78), TODAY), streak: 0 } }), level: 'warn' },
  ready: { facts: baseFacts(), level: 'good' },
  'readiness-unknown': { facts: freshDevice(), level: 'info' },
  'cmj-drop': { facts: baseFacts({ readiness: { ...dayReadiness(cmj(39), week(7.5, 78), TODAY), streak: 0 } }), level: 'info' },
  'sleep-warnings': { facts: baseFacts({ readiness: { ...dayReadiness([], week(5, 55), TODAY), streak: 0 } }), level: 'warn' },
  'sleep-missing': { facts: freshDevice(), level: 'info' },
  'load-high': { facts: baseFacts({ loads: [{ key: 'session', name: '整体负荷', entries: loadDays(600, 5) }] }), level: 'warn' },
  'load-usual': { facts: baseFacts({ loads: [{ key: 'session', name: '整体负荷', entries: loadDays(100, 40) }] }), level: 'info' },
  // A week of six days at 100 and one at 140: mean 105.7, SD 14.0, monotony 7.6 — far past the 2 line (Foster 1998).
  'load-monotony': {
    facts: baseFacts({
      loads: [
        {
          key: 'session',
          name: '整体负荷',
          entries: [
            { date: addDays(TODAY, -1), load: 140 },
            ...[2, 3, 4, 5, 6, 7].map((d) => ({ date: addDays(TODAY, -d), load: 100 })),
          ],
        },
      ],
    }),
    level: 'info',
  },
  injury: { facts: baseFacts({ injury: injuryStatus(knee, TODAY) }), level: 'warn' },
  taper: { facts: baseFacts({ daysToGoal: 7 }), level: 'info' },
  'jump-cap': { facts: baseFacts({ plan: { contacts: 160, depthJump: false } }), level: 'warn' },
  'plyo-spacing': {
    facts: baseFacts({ plan: { contacts: 40, depthJump: false }, loads: [{ key: 'jump', name: JUMP, entries: [{ date: addDays(TODAY, -1), load: 60 }] }] }),
    level: 'warn',
  },
  'strength-base': { facts: baseFacts({ plan: { contacts: 40, depthJump: true }, squatRatio: 1.2 }), level: 'warn' },
  'heavy-athlete': { facts: baseFacts({ plan: { contacts: 40, depthJump: false }, bodyMassKg: 104 }), level: 'info' },
  'reach-gain': { facts: baseFacts({ reach: [{ date: addDays(TODAY, -2), reach: { stand: 300, step3: 312 } }] }), level: 'info' },
  'reach-technique': { facts: baseFacts({ reach: [{ date: addDays(TODAY, -2), reach: { stand: 300, step3: 301 } }] }), level: 'info' },
  'reach-down': {
    facts: baseFacts({
      reach: [
        { date: addDays(TODAY, -1), reach: { step3: 315 } },
        { date: addDays(TODAY, -8), reach: { step3: 340 } },
        { date: addDays(TODAY, -15), reach: { step3: 340 } },
        { date: addDays(TODAY, -22), reach: { step3: 340 } },
      ],
    }),
    level: 'warn',
  },
};

describe('the rule library', () => {
  it('gives every rule an id that is used once and a source to answer for it', () => {
    const seen = RULES.map((r) => r.id);
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual(Object.keys(TRIGGERS).sort());
    for (const r of RULES) expect(r.source.trim().length).toBeGreaterThan(10);
  });

  it('fires each rule on its condition, at the level it claims', () => {
    for (const [id, { facts, level }] of Object.entries(TRIGGERS) as [RuleId, { facts: RuleFacts; level: RuleLevel }][]) {
      const lines = runRules(facts).filter((i) => i.id === id);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(line.level).toBe(level);
      for (const line of lines) expect(line.text.trim()).not.toBe('');
    }
  });

  it('stays silent when nothing is wrong: only the all-clear lines', () => {
    expect(runRules(baseFacts()).map((i) => [i.id, i.level])).toEqual([
      ['sleep-enough', 'good'],
      ['ready', 'good'],
    ]);
  });

  it('invents nothing on a device that has not synced yet', () => {
    const items = runRules(freshDevice());
    expect(items.map((i) => i.id)).toEqual(['sleep-missing', 'readiness-unknown']);
    expect(items.every((i) => i.level === 'info')).toBe(true);
  });

  it('puts warnings first, then notes, then the all-clear', () => {
    const facts = baseFacts({
      readiness: { ...dayReadiness(cmj(34), week(5, 55), TODAY), streak: 3 },
      injury: injuryStatus(knee, TODAY),
      daysToGoal: 7,
      plan: { contacts: 160, depthJump: true },
      squatRatio: 1.2,
    });
    const order = runRules(facts).map((i) => i.level);
    expect(order[0]).toBe('warn');
    expect(order.lastIndexOf('warn')).toBeLessThan(order.indexOf('info'));
  });

  it('gives the same lines for the same facts, whatever order the records arrive in', () => {
    const reach = [
      { date: addDays(TODAY, -1), reach: { step3: 315 } },
      { date: addDays(TODAY, -8), reach: { step3: 340 } },
      { date: addDays(TODAY, -15), reach: { step3: 340 } },
    ];
    const a = runRules(baseFacts({ reach }));
    expect(JSON.stringify(runRules(baseFacts({ reach })))).toBe(JSON.stringify(a));
    expect(JSON.stringify(runRules(baseFacts({ reach: [...reach].reverse() })))).toBe(JSON.stringify(a));
  });

  it('reads the jump gap from the jump load only, and ignores today and the other load', () => {
    const loads = [
      { key: 'session' as const, name: '整体负荷', entries: [{ date: addDays(TODAY, -1), load: 500 }] },
      { key: 'jump' as const, name: JUMP, entries: [{ date: addDays(TODAY, -1), load: 0 }, { date: addDays(TODAY, -3), load: 60 }, { date: TODAY, load: 40 }] },
    ];
    expect(lastJumpDaysAgo(baseFacts({ loads }))).toBe(3);
    expect(lastJumpDaysAgo(baseFacts({ loads: [loads[0]] }))).toBeNull();
    expect(ids(TRIGGERS['plyo-spacing'].facts)).toContain('plyo-spacing');
  });

  it('leaves the touch baseline out of its own comparison and needs three earlier sessions', () => {
    const facts = (n: number) =>
      baseFacts({
        reach: [
          { date: addDays(TODAY, -1), reach: { step3: 315 } },
          ...Array.from({ length: n }, (_, i) => ({ date: addDays(TODAY, -8 - i * 7), reach: { step3: 340 } })),
        ],
      });
    expect(reachDrop(facts(3))).toEqual({ best: 315, n: 3, pct: (340 - 315) / 340 });
    expect(reachDrop(facts(2))).toBeNull();
    expect(reachRecords(facts(1)).map((r) => r.date)).toEqual([addDays(TODAY, -1), addDays(TODAY, -8)]);
  });

  it('reads a load as high only past the ratio line, and says which load it is', () => {
    const high = TRIGGERS['load-high'].facts;
    expect(acwrOn(high.loads[0].entries, TODAY)!).toBeGreaterThan(ACWR_HIGH);
    expect(textOf(high, 'load-high')).toContain('整体负荷');
    expect(ids(high)).not.toContain('load-usual');
    const usual = TRIGGERS['load-usual'].facts;
    expect(acwrOn(usual.loads[0].entries, TODAY)!).toBeLessThan(ACWR_HIGH);
    expect(ids(usual)).not.toContain('load-high');
  });

  it('keeps the depth jump gate on the strength line and the weight note off strength work', () => {
    expect(ids(baseFacts({ plan: { contacts: 40, depthJump: true }, squatRatio: 1.6 }))).not.toContain('strength-base');
    // The gate is on the depth jump itself, not on how many contacts the session holds.
    expect(ids(baseFacts({ plan: { contacts: 0, depthJump: true }, squatRatio: 1.2 }))).toEqual(['strength-base', 'sleep-enough', 'ready']);
    expect(ids(baseFacts({ plan: { contacts: 40, depthJump: false }, bodyMassKg: 104 }))).toEqual(['heavy-athlete', 'sleep-enough', 'ready']);
    expect(textOf(TRIGGERS['heavy-athlete'].facts, 'heavy-athlete')).toContain('104');
  });

  it('reads the touch heights in words the athlete can act on', () => {
    expect(textOf(TRIGGERS['reach-gain'].facts, 'reach-gain')).toContain('助跑加成 12.0 cm');
    expect(textOf(TRIGGERS['reach-technique'].facts, 'reach-technique')).toContain('助跑只多跳了 1.0 cm');
    expect(textOf(baseFacts({ reach: [{ date: TODAY, reach: { stand: 300, step3: 298 } }] }), 'reach-technique')).toContain('助跑没有比原地高');
    // A record older than two weeks is history, not today's advice.
    expect(ids(baseFacts({ reach: [{ date: addDays(TODAY, -30), reach: { stand: 300, step3: 312 } }] }))).toEqual(['sleep-enough', 'ready']);
  });

  it('keeps the CMJ drop on the same 5 % line as readiness', () => {
    expect(levelsOf(TRIGGERS['cmj-drop'].facts, 'cmj-drop')).toEqual(['info']);
    const big = baseFacts({ readiness: { ...dayReadiness(cmj(34), week(7.5, 78), TODAY), streak: 0 } });
    expect(levelsOf(big, 'cmj-drop')).toEqual(['warn']);
    expect(textOf(baseFacts({ readiness: { ...dayReadiness(cmj(39), week(7.5, 78), TODAY), streak: 0 } }), 'cmj-drop')).toContain('2.5%');
  });

  it('reads today’s contacts against the athlete’s level, one level down on a sore lower limb', () => {
    // 130 contacts: past the intermediate cap (120) an athlete with no level set reads, inside the advanced one (140).
    expect(ids(baseFacts({ plan: { contacts: 130, depthJump: false } }))).toEqual(['jump-cap', 'sleep-enough', 'ready']);
    expect(ids(baseFacts({ plan: { contacts: 130, depthJump: false }, jumpLevel: 'beginner' }))).toContain('jump-cap');
    expect(ids(baseFacts({ plan: { contacts: 130, depthJump: false }, jumpLevel: 'advanced' }))).not.toContain('jump-cap');
    // A lower-limb site past 2 drops the level one row: an intermediate athlete reads the beginner cap of 100.
    expect(ids(baseFacts({ plan: { contacts: 110, depthJump: false }, injury: injuryStatus(knee, TODAY) }))).toContain('jump-cap');
    expect(textOf(baseFacts({ plan: { contacts: 130, depthJump: false }, injury: injuryStatus(knee, TODAY) }), 'jump-cap')).toContain('初级每节参考上限 100 次');
    // A clean bill of health keeps the athlete's own row.
    const clear = [{ date: addDays(TODAY, -1), kind: 'session' as const, site: 'knee' as const, pain: 1, impact: 0 as const, onset: 'overuse' as const }];
    expect(ids(baseFacts({ plan: { contacts: 110, depthJump: false }, injury: injuryStatus(clear, TODAY) }))).not.toContain('jump-cap');
  });

  it('reads monotony over the seven complete days, leaving today out of the week', () => {
    const week = TRIGGERS['load-monotony'].facts;
    expect(textOf(week, 'load-monotony')).toContain('单调性 7.6');
    // A heavy session today is still being trained: it does not touch yesterday's week.
    const withToday = baseFacts({
      loads: [
        {
          key: 'session',
          name: '整体负荷',
          entries: [...week.loads[0].entries, { date: TODAY, load: 9000 }],
        },
      ],
    });
    expect(textOf(withToday, 'load-monotony')).toContain('单调性 7.6');
    // A week with a rest day and a heavy day has the swing monotony reads for: 0,0,0,0,0,0,700 is not monotonous.
    const varied = baseFacts({ loads: [{ key: 'session', name: '整体负荷', entries: [{ date: addDays(TODAY, -3), load: 700 }] }] });
    expect(ids(varied)).not.toContain('load-monotony');
  });
});

