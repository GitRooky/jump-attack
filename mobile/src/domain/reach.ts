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

/** The four kinds, in run-up order. */
export const REACH_TESTS: { key: ReachKey; name: string }[] = [
  { key: 'stand', name: '原地摸高' },
  { key: 'step1', name: '一步助跑摸高' },
  { key: 'step2', name: '两步助跑摸高' },
  { key: 'step3', name: '三步助跑摸高' },
];

// Names are shown in the current language (i18n).
localized([REACH_TESTS], 'name');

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
