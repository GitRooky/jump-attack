import { APPROACH_TOUCH } from './metrics';

/**
 * The line the athlete is training towards. It is whatever touch height they set in 我的 (as long as it is a height a
 * touch can be read at, domain/metrics.ts `approach_touch`); with none set, the dunk line — rim plus the clearance a
 * dunking hand needs — stands in, so nothing changes for someone who never set a target.
 */
export type LineSource = 'target' | 'dunk';

export type GoalLine = {
  /** What the gap, the progress bar and the trend forecast are measured against. */
  line: number;
  source: LineSource;
  /** The dunk line when a target overrides it and the two differ; null otherwise (nothing extra to draw). */
  dunk: number | null;
};

/** A target height counts only when it is a number a touch height can be: the range the approach test reads at. */
function plausibleTarget(targetTouchCm: number | null | undefined): number | null {
  const [lo, hi] = APPROACH_TOUCH.range ?? [150, 420];
  if (targetTouchCm == null || !Number.isFinite(targetTouchCm) || targetTouchCm < lo || targetTouchCm > hi) return null;
  return targetTouchCm;
}

/** The line to draw and measure against, from the athlete's target and the dunk line the diagnosis uses. */
export function goalLine(targetTouchCm: number | null | undefined, dunk: number): GoalLine {
  const target = plausibleTarget(targetTouchCm);
  if (target == null) return { line: dunk, source: 'dunk', dunk: null };
  return { line: target, source: 'target', dunk: Math.abs(dunk - target) < 0.05 ? null : dunk };
}
