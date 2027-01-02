import { addDays, compareISODate, dayNumToDate, type ISODate } from './dates';
import { isJump, type Adjustment, type Prescription, type SessionTemplate } from './plan';

import { localized, tr } from '@/i18n';

/**
 * Injury records, written the way sports-medicine practice asks for them: the site (an OSIICS-style body region), the
 * pain it causes now (NPRS 0–10), how much it changes training (the OSTRC overuse questionnaire's four levels,
 * Clarsen 2013) and whether it came from one movement or built up over time. The pain grades follow the
 * pain-monitoring model (Silbernagel 2007): up to {@link PAIN_OK} during training is fine, above {@link PAIN_LIMIT}
 * the jumps are cut, at {@link PAIN_STOP} jumping stops, and a morning after that is worse than the morning before is
 * a red light too. Only the lower-limb sites change the session; an upper-body record is kept and shown.
 */

export type InjurySite = 'knee' | 'achilles' | 'calf' | 'hamstring' | 'quad' | 'hip' | 'low_back' | 'ankle' | 'foot' | 'shoulder' | 'elbow' | 'other';

export type SiteDef = { code: InjurySite; name: string; leg: boolean };

export const INJURY_SITES: SiteDef[] = localized<SiteDef[]>(
  [
    { code: 'knee', name: '膝 / 髌腱', leg: true },
    { code: 'achilles', name: '跟腱', leg: true },
    { code: 'calf', name: '小腿', leg: true },
    { code: 'hamstring', name: '大腿后群', leg: true },
    { code: 'quad', name: '大腿前群', leg: true },
    { code: 'hip', name: '髋 / 腹股沟', leg: true },
    { code: 'low_back', name: '腰背', leg: false },
    { code: 'ankle', name: '踝', leg: true },
    { code: 'foot', name: '足 / 足底', leg: true },
    { code: 'shoulder', name: '肩', leg: false },
    { code: 'elbow', name: '肘 / 腕', leg: false },
    { code: 'other', name: '其他', leg: false },
  ],
  'name',
);

export function siteName(code: InjurySite): string {
  return INJURY_SITES.find((s) => s.code === code)?.name ?? code;
}

export function isLegSite(code: InjurySite): boolean {
  return INJURY_SITES.find((s) => s.code === code)?.leg ?? false;
}

/** The worst during a day's training, and the morning after it. */
export type InjuryKind = 'session' | 'morning';

/** How a record was taken: during a day's training, or the morning after it. */
export const KIND_NAMES: Record<InjuryKind, string> = localized({ session: '训练中', morning: '次日早上' });

/** How much the injury changes training: the OSTRC questionnaire's four levels. */
export type InjuryImpact = 0 | 1 | 2 | 3;
export type InjuryOnset = 'acute' | 'overuse';

export const IMPACT_NAMES: Record<InjuryImpact, string> = localized({
  0: '不影响训练',
  1: '有点影响，能照常练',
  2: '明显影响，要减量',
  3: '练不了',
});

export const ONSET_NAMES: Record<InjuryOnset, string> = localized({ acute: '一次动作引起', overuse: '逐渐出现' });

export type InjuryEntry = {
  date: ISODate;
  kind: InjuryKind;
  site: InjurySite;
  /** Pain now, NPRS 0 (none) to 10 (worst). */
  pain: number;
  impact: InjuryImpact;
  onset: InjuryOnset;
};

export const PAIN_HINT = '0 不疼 · 10 最疼';
/** Up to this in training: carry on as planned. */
export const PAIN_OK = 2;
/** Above this in training: cut the jumps. */
export const PAIN_LIMIT = 5;
/** This much at any time: stop loading that part and have it looked at. */
export const PAIN_STOP = 7;
/** How long a record still says something about today: a training week. */
export const INJURY_WINDOW_DAYS = 7;

export type InjuryLight = 'green' | 'yellow' | 'red' | 'stop';

const LIGHT_ORDER: Record<InjuryLight, number> = { green: 0, yellow: 1, red: 2, stop: 3 };

const worstLight = (a: InjuryLight, b: InjuryLight) => (LIGHT_ORDER[a] >= LIGHT_ORDER[b] ? a : b);

const RED_ACTION = '这次跳跃减半，不做跳深';
const STOP_ACTION = '这个部位先不加负荷，找康复师或医生看一下；App 不做医疗判断';

/** How bad one record is on its own: the pain grade and how much it changes training, whichever is worse. */
export function entryLight(e: Pick<InjuryEntry, 'pain' | 'impact'>): InjuryLight {
  if (e.pain >= PAIN_STOP || e.impact === 3) return 'stop';
  if (e.pain > PAIN_LIMIT || e.impact === 2) return 'red';
  if (e.pain > PAIN_OK || e.impact === 1) return 'yellow';
  return 'green';
}

/** One line per site: what it says and what to do about it. */
function reasonFor(e: InjuryEntry, light: InjuryLight): string {
  const { site, pain } = { site: siteName(e.site), pain: e.pain };
  const impact = IMPACT_NAMES[e.impact];
  if (light === 'stop') return tr('{site}：{pain} 分，{impact}；{STOP_ACTION}', { site, pain, impact, STOP_ACTION: tr(STOP_ACTION) });
  if (light === 'red') return tr('{site}：{pain} 分，{impact}；{RED_ACTION}', { site, pain, impact, RED_ACTION: tr(RED_ACTION) });
  return tr('{site}：{pain} 分，{impact}', { site, pain, impact });
}

/** A day and morning of one site: the pain grade, the morning after against the morning before, two reds in a row. */
function readSite(session: InjuryEntry, prev: InjuryEntry | undefined, mornings: InjuryEntry[]): InjuryLight {
  let light = entryLight(session);
  const weekAgo = addDays(session.date, -INJURY_WINDOW_DAYS);
  const nextDay = addDays(session.date, 1);
  // The morning before training is a baseline only from the same week.
  let before: InjuryEntry | undefined;
  let after: InjuryEntry | undefined;
  for (const m of mornings) {
    if (m.date <= session.date && m.date >= weekAgo) before = m;
    if (!after && m.date === nextDay) after = m;
  }
  if (after && (before ? after.pain > before.pain : after.pain > PAIN_LIMIT)) light = worstLight(light, entryLight(after) === 'stop' ? 'stop' : 'red');
  if (light === 'red' && prev && entryLight(prev) === 'red') return 'stop';
  return light;
}

export type SiteStatus = {
  site: InjurySite;
  /** Today's light for this site. */
  light: InjuryLight;
  /** The record the light was read from (the newest one before today). */
  entry: InjuryEntry;
  reason: string | null;
};

export type InjuryStatus = {
  /** The worst lower-limb site: only those change the session. */
  light: InjuryLight;
  /** One line per site that isn't green. */
  reasons: string[];
  sites: SiteStatus[];
};

/**
 * 训练建议里的伤病那几行: one short line per site recorded in the window — what the pain grade means for today's
 * training and the one thing to do about it. A session may have one sore site or several: each gets its own line, the
 * worst first. Reads the same injury log the training tab and the workout screen write.
 */
export function injuryAdvice(status: InjuryStatus): string[] {
  return [...status.sites]
    .sort((a, b) => LIGHT_ORDER[b.light] - LIGHT_ORDER[a.light])
    .map((s) => {
      const site = siteName(s.site);
      const pain = s.entry.pain;
      if (s.light === 'stop') return tr('{site}：{pain} 分，先不加负荷，找康复师或医生看一下', { site, pain });
      if (s.light === 'red') return tr('{site}：{pain} 分，跳跃减半，不做跳深', { site, pain });
      if (s.light === 'yellow') return tr('{site}：{pain} 分，照常练，疼痛别超过 3 分', { site, pain });
      return tr('{site}：{pain} 分，照常练', { site, pain });
    });
}

/**
 * The injuries that still say something about training on `date`: the records of the last {@link INJURY_WINDOW_DAYS}
 * days before it (a record logged today is today's answer, so it changes tomorrow's plan, not today's). Null when
 * nothing was logged that recently.
 */
export function injuryStatus(entries: InjuryEntry[], date: ISODate): InjuryStatus | null {
  const from = addDays(date, -INJURY_WINDOW_DAYS);
  const sessions = new Map<InjurySite, InjuryEntry[]>();
  const mornings = new Map<InjurySite, InjuryEntry[]>();
  for (const e of [...entries].sort((a, b) => compareISODate(a.date, b.date))) {
    // Yesterday's session is read with the morning after it, which can be today; a session logged today waits.
    if (e.date < from || (e.kind === 'session' ? e.date >= date : e.date > date)) continue;
    const map = e.kind === 'session' ? sessions : mornings;
    const list = map.get(e.site);
    if (list) list.push(e);
    else map.set(e.site, [e]);
  }
  const sites: SiteStatus[] = [];
  for (const [site, list] of sessions) {
    const last = list[list.length - 1];
    const light = readSite(last, list[list.length - 2], mornings.get(site) ?? []);
    sites.push({ site, light, entry: last, reason: light === 'green' ? null : reasonFor(last, light) });
  }
  if (!sites.length) return null;
  const light = sites.filter((s) => isLegSite(s.site)).reduce<InjuryLight>((acc, s) => worstLight(acc, s.light), 'green');
  return { light, reasons: sites.filter((s) => s.light !== 'green').map((s) => s.reason!), sites };
}

/** The newest record of each site among the last {@link INJURY_WINDOW_DAYS} days up to and including `date`. */
export function recentInjuries(entries: InjuryEntry[], date: ISODate): InjuryEntry[] {
  const from = addDays(date, -INJURY_WINDOW_DAYS);
  const newest = new Map<InjurySite, InjuryEntry>();
  for (const e of [...entries].sort((a, b) => compareISODate(a.date, b.date))) {
    if (e.date >= from && e.date <= date) newest.set(e.site, e);
  }
  return [...newest.values()];
}

/**
 * 伤病走势: one record of a site as its curve reads it — the pain that day (0–10), how much it changed training, and
 * how it came on.
 */
export type InjuryPoint = { date: ISODate; kind: InjuryKind; pain: number; impact: InjuryImpact; onset: InjuryOnset };

export type InjurySiteSeries = {
  site: InjurySite;
  name: string;
  /** Every record of the site, oldest first; the morning after a session is a point of its own on its own day. */
  points: InjuryPoint[];
  firstDate: ISODate;
  lastDate: ISODate;
  /** The pain of the newest record. */
  lastPain: number;
  /** The worst pain ever recorded for the site. */
  maxPain: number;
  count: number;
};

/**
 * Every site ever recorded, most recently recorded first, each with its records oldest first: what the 历史 tab's
 * 伤病 rows and each site's own curve are drawn from. A session and the morning after it are two points; the pain
 * grade is what is drawn, the impact read beside it.
 */
export function injurySeries(entries: InjuryEntry[]): InjurySiteSeries[] {
  const bySite = new Map<InjurySite, InjuryPoint[]>();
  for (const e of entries) {
    const p: InjuryPoint = { date: e.date, kind: e.kind, pain: e.pain, impact: e.impact, onset: e.onset };
    const list = bySite.get(e.site);
    if (list) list.push(p);
    else bySite.set(e.site, [p]);
  }
  return [...bySite.entries()]
    .map(([site, points]) => {
      const sorted = points
        .slice()
        .sort((a, b) => compareISODate(a.date, b.date) || (a.kind === b.kind ? 0 : a.kind === 'session' ? -1 : 1));
      const last = sorted[sorted.length - 1];
      return {
        site,
        name: siteName(site),
        points: sorted,
        firstDate: sorted[0].date,
        lastDate: last.date,
        lastPain: last.pain,
        maxPain: sorted.reduce((worst, p) => (p.pain > worst ? p.pain : worst), 0),
        count: sorted.length,
      };
    })
    .sort((a, b) => (a.lastDate === b.lastDate ? (a.site < b.site ? -1 : 1) : a.lastDate < b.lastDate ? 1 : -1));
}

/** The history page code of a site's curve: `injury:knee` (app/history/[metric].tsx routes it to its own reader). */
const INJURY_CODE_PREFIX = 'injury:';

export const injuryCode = (site: InjurySite): string => `${INJURY_CODE_PREFIX}${site}`;

/** The site a history code names, or null when the code is not an injury's. */
export function injurySiteOf(code: string): InjurySite | null {
  if (!code.startsWith(INJURY_CODE_PREFIX)) return null;
  const site = code.slice(INJURY_CODE_PREFIX.length);
  return INJURY_SITES.some((s) => s.code === site) ? (site as InjurySite) : null;
}

export type InjuryIndex = {
  /** Whether `injuryStatus(entries, date)` cuts jumps ('red' or 'stop') on that day. */
  isBadOnDay: (dayNum: number) => boolean;
};

/** Pre-reads the injury records for the batch lookups in `target.ts poorDays`. */
export function createInjuryIndex(entries: InjuryEntry[]): InjuryIndex {
  return {
    isBadOnDay(dayNum: number): boolean {
      const light = injuryStatus(entries, dayNumToDate(dayNum))?.light ?? 'green';
      return light === 'red' || light === 'stop';
    },
  };
}

const isDepthJump = (p: Prescription) => p.code === 'depth_jump';

/** Red: half the jumps and no depth jumps. Stop: no jumps at all. Green and yellow train as planned. */
export function adjustForInjury(session: SessionTemplate, light: InjuryLight | null | undefined): { session: SessionTemplate; adjustments: Adjustment[] } {
  if (light !== 'red' && light !== 'stop') return { session, adjustments: [] };
  const adjustments: Adjustment[] = [];
  const items: Prescription[] = [];
  for (const p of session.items) {
    if (!isJump(p)) {
      items.push(p);
    } else if (light === 'stop' || isDepthJump(p)) {
      adjustments.push({ code: p.code, name: p.name, change: tr('今天取消'), cause: 'injury' });
    } else {
      const sets = Math.max(1, Math.round(p.sets / 2));
      if (sets !== p.sets) adjustments.push({ code: p.code, name: p.name, change: tr('{sets} 组 → {sets2} 组', { sets: p.sets, sets2: sets }), cause: 'injury' });
      items.push({ ...p, sets });
    }
  }
  return { session: { ...session, items }, adjustments };
}

/** NSCA ground contacts per session: beginner 80–100, intermediate 100–120, advanced 120–140. */
export const JUMP_GUIDE = { beginner: [80, 100], intermediate: [100, 120], advanced: [120, 140] } as const;

/** How the athlete's plyometrics are read: the row of {@link JUMP_GUIDE} for their training level. */
export type JumpLevel = keyof typeof JUMP_GUIDE;
export const JUMP_LEVELS: readonly JumpLevel[] = ['beginner', 'intermediate', 'advanced'];
/** The row read while the athlete has not picked one (athlete.jump_level is empty). */
export const DEFAULT_JUMP_LEVEL: JumpLevel = 'intermediate';
export const JUMP_LEVEL_NAMES: Record<JumpLevel, string> = localized({ beginner: '初级', intermediate: '中级', advanced: '高级' });

/** The athlete's stored level (athlete.jump_level), read as intermediate when it is empty or unknown. */
export function jumpLevelOf(raw: string | null | undefined): JumpLevel {
  return JUMP_LEVELS.find((l) => l === raw) ?? DEFAULT_JUMP_LEVEL;
}

/** The top of a level's per-session range: the cap past which the day warns, without changing the plan. */
export function jumpCap(level: JumpLevel): number {
  return JUMP_GUIDE[level][1];
}

/** The bottom of a level's per-session range: where the reference band starts. */
export function jumpFloor(level: JumpLevel): number {
  return JUMP_GUIDE[level][0];
}

/** One level down (beginner stays there): what a sore lower limb reads today's contacts against. */
export function lowerJumpLevel(level: JumpLevel): JumpLevel {
  return level === 'advanced' ? 'intermediate' : 'beginner';
}

/**
 * The level today's ground contacts are read against: a lower-limb site that is not green (pain past 2, or a session
 * that was cut back) drops the athlete one level. Injury that stops or halves jumps already leaves fewer contacts in
 * the session itself (adjustForInjury); this reads the remainder against the lower guide.
 */
export function jumpLevelFor(level: JumpLevel, status: InjuryStatus | null): JumpLevel {
  return status && status.light !== 'green' ? lowerJumpLevel(level) : level;
}

/** The top of the highest row: the cap the app names when no level is known. */
export const JUMP_WARN = JUMP_GUIDE.advanced[1];

/** The day's ground contacts against the guide of the athlete's level: past its top warns. */
export function jumpVolumeNote(jumps: number, level: JumpLevel = DEFAULT_JUMP_LEVEL): { text: string; warn: boolean } {
  const cap = jumpCap(level);
  const name = JUMP_LEVEL_NAMES[level];
  if (jumps > cap) return { text: tr('今天跳了 {jumps} 次，超过{level}每节参考上限 {cap} 次：下次少跳一些', { jumps, level: name, cap }), warn: true };
  return {
    text: tr('今天跳了 {jumps} 次（{level}每节参考 {low}–{high} 次）', { jumps, level: name, low: jumpFloor(level), high: cap }),
    warn: false,
  };
}

export function painProblem(score: number): string | null {
  return Number.isInteger(score) && score >= 0 && score <= 10 ? null : tr('疼痛按 0–10 分打，0 是不疼，10 是最疼');
}

