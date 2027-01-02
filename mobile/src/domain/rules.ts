import { FATIGUE_DROP } from './assess';
import { addDays, daysBetween, shortDate, type ISODate } from './dates';
import { THRESHOLDS } from './dunk';
import { TAPER_DAYS } from './goal';
import { injuryAdvice, JUMP_LEVEL_NAMES, jumpCap, jumpLevelFor, type InjuryStatus, type JumpLevel } from './injury';
import { loadNote, MONOTONY_HIGH, weekLoad, type DailyLoad, type LoadKey, type WeekLoad } from './load';
import { reachEntries, reachGain, type Reach } from './reach';
import { DELOAD_STREAK, type DayReadiness } from './readiness';
import { SLEEP_DEBT_LOOKBACK, SLEEP_DEBT_NIGHTS, VERY_LOW_SLEEP_SCORE, VERY_SHORT_SLEEP_H } from './recovery';

import { decimal, tr } from '@/i18n';

/**
 * The advice rule library: every line the Train tab says about today is one rule here, with the data it reads, the cut
 * that fires it and the source of that cut. Nothing in this file touches the database, the network or the clock: the
 * screens hand in a plain `RuleFacts` and get lines back, so the same synced data gives the same advice on every
 * device, in that device's language.
 *
 * Two rules hold for every rule in the table:
 * - it stays silent when its data is missing (a phone that has not synced yet must not get an invented verdict),
 * - every cut either comes from a book in `ref/` or from a threshold the repo already justifies, and is named in
 *   `source`. `docs/advice-rules.md` lists them; `rules.test.ts` keeps the two in step.
 */

export type RuleLevel = 'good' | 'info' | 'warn';

export type RuleId =
  | 'sleep-very-short'
  | 'sleep-debt'
  | 'sleep-warnings'
  | 'sleep-missing'
  | 'sleep-enough'
  | 'deload-week'
  | 'fatigue-streak'
  | 'fatigued'
  | 'ready'
  | 'readiness-unknown'
  | 'cmj-drop'
  | 'load-high'
  | 'load-usual'
  | 'load-monotony'
  | 'injury'
  | 'taper'
  | 'jump-cap'
  | 'plyo-spacing'
  | 'strength-base'
  | 'heavy-athlete'
  | 'reach-gain'
  | 'reach-technique'
  | 'reach-down';

/** The day as the rules read it. Built by `domain/advice.ts` from what the screen has; plain data only. */
export type RuleFacts = {
  /** The day read; every window counts back from it, never from the device clock. */
  today: ISODate;
  /** Today's readiness (domain/readiness.ts). */
  readiness: DayReadiness & { streak?: number };
  /** Injuries that still say something about today; null when none were logged this week. */
  injury: InjuryStatus | null;
  /** The daily loads the app keeps (state/load.ts): session RPE × minutes, and jump contacts for the knees. */
  loads: { key: LoadKey; name: string; entries: DailyLoad[] }[];
  /** This calendar week was marked a deload week by the athlete. */
  deloadWeek: boolean;
  /** Days until the dunk goal date; null without one. */
  daysToGoal: number | null;
  /** Today's session as it will be trained, after the readiness and injury cuts; null on a rest day. */
  plan: { contacts: number; depthJump: boolean } | null;
  /** 训练水平: which row of the ground-contact guide the day's contacts are read against (domain/injury.ts). */
  jumpLevel: JumpLevel;
  /** Back-squat 1RM ÷ body mass; null without both numbers. */
  squatRatio: number | null;
  bodyMassKg: number | null;
  /** Every session of the plan that has a touch-height record (domain/reach.ts), in any order. */
  reach: { date: ISODate; reach: Reach | null }[];
};

export type RuleItem = { id: RuleId; level: RuleLevel; text: string; source: string };

export type Rule = {
  id: RuleId;
  /** Where the cut comes from, for docs/advice-rules.md and the tests; never shown on screen. */
  source: string;
  /** A fixed level, or one that depends on the numbers (a big CMJ drop warns, a small one is a note). */
  level: RuleLevel | ((f: RuleFacts) => RuleLevel);
  when: (f: RuleFacts) => boolean;
  /** One line, or several when the rule reads a list (the loads, the sleep warnings, the injured sites). */
  say: (f: RuleFacts) => string | string[];
};

/** Athletes above this weight get plyometrics designed with care (ref/text/07 §2: 体重超过 100 kg 要谨慎设计). */
export const HEAVY_KG = 100;

/** A reach record still says something about today's jump for this long: two training weeks. */
export const REACH_MEMORY_DAYS = 14;

/** The load lines that read high (`high`) or ordinary, in the order the loads were given. */
function loadLines(f: RuleFacts, high: boolean): string[] {
  return f.loads.flatMap((l) => {
    const n = loadNote(l.name, l.entries, f.today);
    return n && n.high === high ? [n.text] : [];
  });
}

/** The last complete week (the 7 days ending yesterday) of the session load, for Foster's monotony. */
function lastWeek(f: RuleFacts): WeekLoad | null {
  const session = f.loads.find((l) => l.key === 'session');
  return session ? weekLoad(session.entries, addDays(f.today, -1)) : null;
}

/** The level today's contacts are read against: a lower-limb site that isn't green drops the athlete one level. */
const levelToday = (f: RuleFacts) => jumpLevelFor(f.jumpLevel, f.injury);

/** Whole days since the last day before today with jump contacts; null when none were logged. */
export function lastJumpDaysAgo(f: RuleFacts): number | null {
  const jump = f.loads.find((l) => l.key === 'jump');
  if (!jump) return null;
  let last: ISODate | null = null;
  for (const e of jump.entries) {
    if (!(e.load > 0) || e.date >= f.today) continue;
    if (last == null || e.date > last) last = e.date;
  }
  return last == null ? null : daysBetween(last, f.today);
}

export type ReachRecord = {
  date: ISODate;
  /** Standing touch, cm; null when not measured that session. */
  stand: number | null;
  /** Best approach touch (one to three steps), cm; null when none was measured. */
  approach: number | null;
  /** The best of all four heights, cm. */
  best: number | null;
  /** The run-up's gain over standing (domain/reach.ts `reachGain`); null unless both ends were measured. */
  gain: number | null;
};

/** The reach records, newest first; records with no height in them are left out. */
export function reachRecords(f: RuleFacts): ReachRecord[] {
  return f.reach
    .filter((r) => r.reach != null)
    .map((r) => {
      const entries = reachEntries(r.reach);
      const approach = entries.filter((e) => e.key !== 'stand').map((e) => e.value);
      return {
        date: r.date,
        stand: typeof r.reach!.stand === 'number' ? r.reach!.stand : null,
        approach: approach.length ? Math.max(...approach) : null,
        best: entries.length ? Math.max(...entries.map((e) => e.value)) : null,
        gain: reachGain(r.reach),
      };
    })
    .filter((r) => r.best != null)
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
}

/** The newest reach record, or null; `fresh` when it is recent enough to read today by. */
function newestReach(f: RuleFacts): ReachRecord | null {
  return reachRecords(f)[0] ?? null;
}

const freshReach = (f: RuleFacts): ReachRecord | null => {
  const r = newestReach(f);
  return r && daysBetween(r.date, f.today) <= REACH_MEMORY_DAYS ? r : null;
};

export type ReachDrop = { best: number; n: number; pct: number };

/**
 * How far the newest touch falls below the sessions before it: the best height of the newest record against the mean
 * of the three or more records before it. Null with fewer than three earlier records, so a thin log never raises a
 * fatigue flag.
 */
export function reachDrop(f: RuleFacts): ReachDrop | null {
  const records = reachRecords(f);
  const newest = records[0];
  const before = records.slice(1).filter((r) => r.date < (newest?.date ?? '') && r.best != null);
  if (!newest || newest.best == null || before.length < 3) return null;
  const mean = before.reduce((s, r) => s + r.best!, 0) / before.length;
  if (!(mean > 0)) return null;
  const pct = (mean - newest.best) / mean;
  return { best: newest.best, n: before.length, pct };
}

/**
 * Sleep comes first in the library: it is the signal the day turns on. Last night's numbers in words, out of whatever
 * was logged ("睡了 4.5 小时，睡眠分数 45").
 */
export function sleptText(f: RuleFacts): string {
  const n = f.readiness.recovery.lastNight;
  const sleep = n.sleep != null ? tr('睡了 {h} 小时', { h: decimal(n.sleep, 1) }) : '';
  const score = n.sleepScore != null ? tr('睡眠分数 {s}', { s: Math.round(n.sleepScore) }) : '';
  return [sleep, score].filter(Boolean).join(tr('，'));
}

/** A night under 5 h, or a score under 50: a poor day on its own (domain/recovery.ts). */
const veryShortNight = (f: RuleFacts) => {
  const n = f.readiness.recovery.lastNight;
  return (n.sleep != null && n.sleep < VERY_SHORT_SLEEP_H) || (n.sleepScore != null && n.sleepScore < VERY_LOW_SLEEP_SCORE);
};

/** Short nights among the last few, last night included (domain/recovery.ts sleep debt). */
const sleepDebt = (f: RuleFacts) => f.readiness.recovery.debtNights >= SLEEP_DEBT_NIGHTS;

/**
 * The rules, in the order a reader of the advice card reads them: sleep first, then the rest of recovery, then load,
 * injuries, the goal, the jump work, and the touch heights. `runRules` moves warnings to the top; inside a level this
 * order holds.
 */
export const RULES: Rule[] = [
  {
    id: 'sleep-very-short',
    source: '03 Bompa & Buzzichelli p.78 (most athletes need about 10 h of sleep); Mah 2011 (sleep extension over 5–7 weeks improved sprint and reaction); domain/recovery.ts VERY_SHORT_SLEEP_H',
    level: 'warn',
    when: veryShortNight,
    say: (f) =>
      tr('昨晚{slept}：睡眠太少，今天按减量练（总量减约 30%，取消最大强度）；能午睡就补 20–30 分钟，今晚提前 1 小时上床。', { slept: sleptText(f) }),
  },
  {
    id: 'sleep-debt',
    source: 'Mah 2011 (sleep debt carries over; one long night does not clear it); domain/recovery.ts SLEEP_DEBT_NIGHTS',
    level: 'warn',
    when: sleepDebt,
    say: (f) =>
      tr('最近 {n} 晚里有 {k} 晚没睡够：睡眠债还没还上，这几天先把觉补回来（今晚睡够 8–10 小时），训练量按减量周处理。', {
        n: SLEEP_DEBT_LOOKBACK,
        k: f.readiness.recovery.debtNights,
      }),
  },
  {
    id: 'sleep-warnings',
    source: '03 Bompa & Buzzichelli p.78 (most athletes need about 10 h of sleep); domain/recovery.ts baselines',
    level: (f) => (f.readiness.recovery.status === 'poor' ? 'warn' : 'info'),
    when: (f) => f.readiness.recovery.warnings.length > 0 && !veryShortNight(f) && !sleepDebt(f),
    say: (f) => f.readiness.recovery.warnings,
  },
  {
    id: 'sleep-missing',
    source: 'domain/recovery.ts (sleep hours and sleep score are the two inputs a day is read from)',
    level: 'info',
    when: (f) => f.readiness.recovery.status === 'unknown',
    say: () => tr('昨晚睡眠还没记：记一次，睡眠时长的判断会更准。'),
  },
  {
    id: 'sleep-enough',
    source: '03 Bompa & Buzzichelli p.78 (most athletes need about 10 h of sleep); domain/recovery.ts baselines',
    level: 'good',
    when: (f) => f.readiness.recovery.status === 'good',
    say: (f) => tr('昨晚{slept}，在你自己近 7 天的范围里：睡眠够，今天可以按计划练。', { slept: sleptText(f) }),
  },
  {
    id: 'deload-week',
    source: '01 Essentials 5e table 21.1; ref/text/07 §4 (every mesocycle needs a deload week)',
    level: 'info',
    when: (f) => f.deloadWeek,
    say: () => tr('本周是减载周：组数约 −40%，RPE −1.5，取消最大强度，把复测留到周末。'),
  },
  {
    id: 'fatigue-streak',
    source: '01 Essentials 5e p.1680 (overreaching into overtraining syndrome); ref/text/07 §4',
    level: 'warn',
    when: (f) => !f.deloadWeek && (f.readiness.streak ?? 0) >= DELOAD_STREAK,
    say: (f) => tr('最近 {streak} 次测量都有疲劳信号：这周考虑按减载周练。', { streak: f.readiness.streak }),
  },
  {
    id: 'fatigued',
    source: '01 Essentials 5e p.1708 fig. 24.15 (perceived recovery is the most sensitive marker, within days)',
    level: 'warn',
    when: (f) => f.readiness.readiness === 'fatigued',
    say: () => tr('今天按疲劳处理：总量减约 30%，取消最大强度练习。'),
  },
  {
    id: 'ready',
    source: 'domain/readiness.ts (CMJ within 5 % of the last 7 sessions, sleep inside its usual range)',
    level: 'good',
    when: (f) => f.readiness.readiness === 'ready',
    say: () => tr('准备度正常，按计划练。'),
  },
  {
    id: 'readiness-unknown',
    source: 'domain/assess.ts cmjReadiness (three earlier sessions make a baseline)',
    level: 'info',
    when: (f) => f.readiness.readiness === 'unknown',
    say: () => tr('CMJ 基线还不够（至少 3 天），先照计划练，练前测一次 CMJ。'),
  },
  {
    id: 'cmj-drop',
    source: '01 Essentials 5e p.1708 (jump height itself is a blunt marker); FATIGUE_DROP 5 % (domain/assess.ts)',
    level: (f) => (f.readiness.dropPct > FATIGUE_DROP ? 'warn' : 'info'),
    when: (f) => f.readiness.today != null && f.readiness.dropPct > 0,
    say: (f) =>
      tr('今天 CMJ 比近期均值低 {pct}%（超过 {FATIGUE_DROP}% 算疲劳）。', {
        pct: decimal(f.readiness.dropPct * 100, 1),
        FATIGUE_DROP: FATIGUE_DROP * 100,
      }),
  },
  {
    id: 'load-high',
    source: 'domain/load.ts (EWMA 7/28 days, ACWR above 1.5); Impellizzeri 2020 (the ratio is not an injury risk)',
    level: 'warn',
    when: (f) => loadLines(f, true).length > 0,
    say: (f) => loadLines(f, true),
  },
  {
    id: 'load-usual',
    source: 'domain/load.ts (EWMA 7/28 days; ±10 % reads as no change; 28 days before the ratio is shown)',
    level: 'info',
    when: (f) => loadLines(f, false).length > 0,
    say: (f) => loadLines(f, false),
  },
  {
    id: 'load-monotony',
    source: "Foster 1998 (monotony = the week's mean daily load ÷ its SD; strain = weekly load × monotony); domain/load.ts MONOTONY_HIGH",
    level: 'info',
    when: (f) => (lastWeek(f)?.monotony ?? 0) > MONOTONY_HIGH,
    say: (f) => {
      const w = lastWeek(f)!;
      return tr('最近 7 天负荷单调性 {m}（日均 ÷ 标准差），超过 {MONOTONY_HIGH}：每天都练成差不多的量，留一天轻松的、一天重的更好。', {
        m: decimal(w.monotony!, 1),
        MONOTONY_HIGH,
      });
    },
  },
  {
    id: 'injury',
    source: 'Silbernagel 2007 (pain monitoring model); Clarsen 2013 (OSTRC overuse levels); domain/injury.ts',
    level: (f) => (f.injury && (f.injury.light === 'red' || f.injury.light === 'stop') ? 'warn' : 'info'),
    // Every site the injury log has written in its window — one sore site or several — gets its own short line
    // (domain/injury.ts injuryAdvice): what the pain grade means for today and the one thing to do about it.
    when: (f) => (f.injury?.sites.length ?? 0) > 0,
    say: (f) => injuryAdvice(f.injury!),
  },
  {
    id: 'taper',
    source: 'Bosquet 2007 meta-analysis (tapers of 8–14 days, volume down 41–60 %); domain/goal.ts TAPER_DAYS',
    level: 'info',
    when: (f) => f.daysToGoal != null && f.daysToGoal > 0 && f.daysToGoal <= TAPER_DAYS,
    say: (f) => tr('离目标日还有 {days} 天：赛前减量期，量减半、强度不变。', { days: f.daysToGoal }),
  },
  {
    id: 'jump-cap',
    source: '01 Essentials 5e table 19.6 p.1279 (ground contacts per session, by training level); domain/injury.ts JUMP_GUIDE',
    level: 'warn',
    when: (f) => (f.plan?.contacts ?? 0) > jumpCap(levelToday(f)),
    say: (f) => {
      const level = levelToday(f);
      return tr('今天计划 {contacts} 次脚触地，超过{level}每节参考上限 {cap} 次：拆成两次课，或减掉几组。', {
        contacts: f.plan!.contacts,
        level: JUMP_LEVEL_NAMES[level],
        cap: jumpCap(level),
      });
    },
  },
  {
    id: 'plyo-spacing',
    source:
      '01 Essentials 5e p.1279 (jump performance can stay down for 72 h after a plyometric session); 03 Bompa & Buzzichelli p.178, p.273 (48 h between high-intensity days)',
    level: 'warn',
    when: (f) => (f.plan?.contacts ?? 0) > 0 && lastJumpDaysAgo(f) === 1,
    say: () => tr('昨天刚跳过：超等长课之间留够 48 小时（跳完 48–72 小时内跳跃表现会低）。'),
  },
  {
    id: 'strength-base',
    source: 'ref/text/07 §2 (squat 1RM at least 1.5 × body mass before high-intensity plyometrics); Suchomel 2016',
    level: 'warn',
    when: (f) => !!f.plan?.depthJump && f.squatRatio != null && f.squatRatio < THRESHOLDS.squatRatio.low,
    say: (f) =>
      tr('深蹲 1RM 只有体重的 {r} 倍，不到 {low} 倍：跳深先不做，先把力量补上。', {
        r: decimal(f.squatRatio!, 2),
        low: THRESHOLDS.squatRatio.low,
      }),
  },
  {
    id: 'heavy-athlete',
    source: 'ref/text/07 §2 (over 100 kg: plyometrics need designing with care)',
    level: 'info',
    when: (f) => (f.plan?.contacts ?? 0) > 0 && f.bodyMassKg != null && f.bodyMassKg > HEAVY_KG,
    say: (f) =>
      tr('体重 {mass} kg 超过 {HEAVY_KG} kg：超等长按低量、低强度设计，跳深要谨慎。', {
        mass: Math.round(f.bodyMassKg!),
        HEAVY_KG,
      }),
  },
  {
    id: 'reach-gain',
    source: 'domain/reach.ts (standing, one, two and three steps measured in the same session); Hank 2012 (approach gain 5.7 ± 3.1 cm)',
    level: 'info',
    when: (f) => {
      const r = freshReach(f);
      return r != null && r.gain != null && r.stand != null && r.approach != null && r.gain > 0;
    },
    say: (f) => {
      const r = freshReach(f)!;
      return tr('上次摸高（{date}）：原地 {stand} cm，助跑最好 {best} cm，助跑加成 {gain} cm。', {
        date: shortDate(r.date),
        stand: r.stand,
        best: r.approach,
        gain: decimal(r.gain!, 1),
      });
    },
  },
  {
    id: 'reach-technique',
    source: 'Hank 2012 (elite basketball players gain 5.7 ± 3.1 cm from a run-up); THRESHOLDS.approachGainCm.low',
    level: 'info',
    when: (f) => {
      const r = freshReach(f);
      return r != null && r.gain != null && r.gain <= THRESHOLDS.approachGainCm.low;
    },
    say: (f) => {
      const gain = freshReach(f)!.gain!;
      return gain > 0
        ? tr('助跑只多跳了 {gain} cm：篮球运动员平均多 {good} ± 3.1 cm，练一下助跑节奏和倒数第二步。', {
            gain: decimal(gain, 1),
            good: THRESHOLDS.approachGainCm.good,
          })
        : tr('助跑没有比原地高（低 {down} cm）：先练助跑节奏和倒数第二步。', { down: decimal(-gain, 1) });
    },
  },
  {
    id: 'reach-down',
    source: 'ref/text/07 §6 (jump height after the warm-up is one of the markers watched for overtraining); FATIGUE_DROP 5 %',
    level: 'warn',
    when: (f) => {
      const d = reachDrop(f);
      return d != null && d.pct > FATIGUE_DROP;
    },
    say: (f) => {
      const d = reachDrop(f)!;
      return tr('这次摸高最高 {best} cm，比前 {n} 次的平均低 {pct}%：也算一个疲劳信号。', {
        best: decimal(d.best, 0),
        n: d.n,
        pct: decimal(d.pct * 100, 1),
      });
    },
  },
];

const LEVEL_ORDER: Record<RuleLevel, number> = { warn: 0, info: 1, good: 2 };

/**
 * Runs the library over one day's facts: warnings first, then notes, then the all-clear line, and inside a level the
 * table's order. Pure: the same facts give the same lines on every device, nothing here reads the clock or the
 * network, and nothing is written back to the database.
 */
export function runRules(facts: RuleFacts): RuleItem[] {
  const out: RuleItem[] = [];
  for (const rule of RULES) {
    if (!rule.when(facts)) continue;
    const level = typeof rule.level === 'function' ? rule.level(facts) : rule.level;
    const said = rule.say(facts);
    for (const text of Array.isArray(said) ? said : [said]) {
      if (text) out.push({ id: rule.id, level, text, source: rule.source });
    }
  }
  // Array.prototype.sort is stable, so rules inside one level keep the table's order.
  return out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);
}

