import type { ISODate } from './dates';

import { decimal, localized, tr } from '@/i18n';

/**
 * The touch heights of one training session, by how long the run-up was: standing, one, two or three steps. The
 * approach touch (domain/metrics.ts, `approach_touch`) stays the north star; these four say how much the run-up adds,
 * measured in the same session so technique and freshness are the same for all four.
 *
 * Same session, same wall: the longer the run-up the shorter the contact time and the more the jump leans on the
 * stretch-shortening cycle — standing jump about 500 ms of contact, the first approach step about 300 ms and the
 * second about 200 ms (ref/爆发力训练设计.pages, 慢速力量训练对运动能力的影响). Jump height after the warm-up is also one
 * of the ways those notes watch for overtraining, hence a number per session rather than a test day (同上, OTS 的监控).
 */
export type ReachKey = 'stand' | 'step1' | 'step2' | 'step3';

/** Only the heights that were measured, in cm from the floor. */
export type Reach = Partial<Record<ReachKey, number>>;

/** The four kinds, in run-up order. `short` is the label a one-line summary in a card can afford. */
export const REACH_TESTS: { key: ReachKey; name: string; short: string }[] = [
  { key: 'stand', name: '原地摸高', short: '原地' },
  { key: 'step1', name: '一步助跑摸高', short: '一步' },
  { key: 'step2', name: '两步助跑摸高', short: '两步' },
  { key: 'step3', name: '三步助跑摸高', short: '三步' },
];

// Names are shown in the current language (i18n).
localized([REACH_TESTS], 'name', 'short');

/** Read off a wall or the backboard, the same scale as the approach touch (APPROACH_TOUCH.range). */
export const REACH_RANGE: [number, number] = [150, 420];

/** Why a typed touch height can't be right, or null when it looks plausible. */
export function reachProblem(value: number): string | null {
  const [min, max] = REACH_RANGE;
  if (!Number.isFinite(value) || value < min || value > max) return tr('摸高一般在 {span} cm，检查一下输入', { span: `${min}–${max}` });
  return null;
}

/** The heights that were given, in run-up order; anything that isn't a number is left out. */
export function reachEntries(reach: Reach | null | undefined): { key: ReachKey; name: string; value: number }[] {
  if (!reach) return [];
  return REACH_TESTS.flatMap((t) => {
    const v = reach[t.key];
    return typeof v === 'number' && Number.isFinite(v) ? [{ key: t.key, name: t.name, value: v }] : [];
  });
}

/**
 * What the run-up adds: the best approach touch of the session minus the standing one, in cm. The standing touch
 * isn't its own approach, so it can't be the best of them; a negative gain means even the approach ends up lower.
 * Null unless both ends were measured — a standing jump alone says nothing about the approach.
 */
export function reachGain(reach: Reach | null | undefined): number | null {
  const stand = reach?.stand;
  if (typeof stand !== 'number' || !Number.isFinite(stand)) return null;
  const approach = reachEntries(reach).filter((e) => e.key !== 'stand');
  if (approach.length === 0) return null;
  return Math.max(...approach.map((e) => e.value)) - stand;
}

/** The gain the way the session card says it, or null when there is nothing to compare. */
export function reachNote(reach: Reach | null | undefined): string | null {
  const gain = reachGain(reach);
  if (gain == null) return null;
  if (Math.abs(gain) < 0.05) return tr('助跑和原地摸得一样高');
  return gain > 0
    ? tr('助跑加成 {gain} cm：最好的一次比原地高', { gain: decimal(gain, 1) })
    : tr('最好的一次比原地还低 {down} cm', { down: decimal(-gain, 1) });
}

/** The four reaches as rows in 历史: the same scale as 助跑摸高 (cm off a wall), each with its own page. */
export type ReachMetric = { key: ReachKey; code: string; name: string; color: string; unit: string; decimals: number };

/** A shade closer to the rim orange the longer the run-up, as each step is closer to the full approach. */
const REACH_COLOR: Record<ReachKey, string> = { stand: '#2340C8', step1: '#985100', step2: '#B92F1C', step3: '#D9541E' };

export const REACH_METRICS: ReachMetric[] = REACH_TESTS.map((t) => ({
  key: t.key,
  code: `reach_${t.key}`,
  get name() {
    return t.name;
  },
  color: REACH_COLOR[t.key],
  unit: 'cm',
  decimals: 1,
}));

/** The reach a history page asks for by its code (`reach_step2`), or null for any other metric. */
export function reachMetric(code: string): ReachMetric | null {
  return REACH_METRICS.find((m) => m.code === code) ?? null;
}

/** One kind of reach over the sessions that measured it, oldest day first. */
export function reachSeries(days: { date: ISODate; reach: Reach }[], key: ReachKey): { date: ISODate; value: number }[] {
  return days.flatMap((d) => {
    const v = d.reach[key];
    return typeof v === 'number' && Number.isFinite(v) ? [{ date: d.date, value: v }] : [];
  });
}
