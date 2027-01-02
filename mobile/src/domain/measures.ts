/**
 * 高度 / 距离 on a set: a jump is measured over a height (a touch target, a box under the feet) or a distance, not
 * in kilos, and an item involves neither by default. Both are kept in cm — inches typed in are converted — so one
 * exercise's curve reads on one scale, and 动作负荷 draws it beside the load (domain/exerciseLoad.ts).
 */
import { tr } from '@/i18n';

export const INCH_CM = 2.54;

/** What a set was measured over: the height it reached or the distance it covered. */
export type MeasureKind = 'height' | 'distance';
/** How the number is typed in: centimetres, or inches (stored as cm). */
export type MeasureUnit = 'cm' | 'in';

export const MEASURE_KINDS: MeasureKind[] = ['height', 'distance'];
export const MEASURE_UNITS: MeasureUnit[] = ['cm', 'in'];

/** The most a value can be, in cm: taller than any touch target, farther than any jump. */
export const MEASURE_MAX_CM: Record<MeasureKind, number> = { height: 500, distance: 5000 };

/** A set as the measure helpers need it: its exercise and the two cm columns. */
export type MeasuredSet = { exercise_code: string; height_cm?: number | null; distance_cm?: number | null };

export function measureName(kind: MeasureKind): string {
  return kind === 'height' ? tr('高度') : tr('距离');
}

/** The unit as the input shows it: cm, or 英寸. */
export function unitName(unit: MeasureUnit): string {
  return unit === 'in' ? tr('英寸') : 'cm';
}

/** cm out of a number typed in the chosen unit, to a tenth of a cm. */
export function toCm(value: number, unit: MeasureUnit): number {
  return Math.round(value * (unit === 'in' ? INCH_CM : 1) * 10) / 10;
}

/** A stored cm the way the input shows it in the chosen unit. */
export function fromCm(cm: number, unit: MeasureUnit): number {
  return Math.round((cm / (unit === 'in' ? INCH_CM : 1)) * 10) / 10;
}

/** "高度 312 cm" — how a value is written wherever cm is the unit. */
export function measureText(kind: MeasureKind, cm: number): string {
  return tr('{name} {v} cm', { name: measureName(kind), v: cm });
}

/** A typed value: cm when it is a number inside the limits, null when blank (the set has no measure). */
export function parseMeasure(
  text: string,
  unit: MeasureUnit,
  kind: MeasureKind,
): { ok: true; cm: number | null } | { ok: false; problem: string } {
  const s = text.trim();
  if (s === '') return { ok: true, cm: null };
  const n = Number(s.replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return { ok: false, problem: tr('{name}要填一个数', { name: measureName(kind) }) };
  const cm = toCm(n, unit);
  const max = MEASURE_MAX_CM[kind];
  if (cm > max) {
    return {
      ok: false,
      problem: tr('{name}要在 0–{MAX} {unit} 之间，检查一下输入', {
        name: measureName(kind),
        MAX: unit === 'in' ? fromCm(max, 'in') : max,
        unit: unitName(unit),
      }),
    };
  }
  return { ok: true, cm };
}

/** The best a day's sets reached: the highest or the farthest, cm; null when none of them was measured. */
export function loggedMeasure(sets: MeasuredSet[], code: string, kind: MeasureKind): number | null {
  let best: number | null = null;
  for (const s of sets) {
    if (s.exercise_code !== code) continue;
    const v = kind === 'height' ? s.height_cm : s.distance_cm;
    if (v == null) continue;
    if (best == null || v > best) best = v;
  }
  return best;
}

/** Which measure an item's logged sets carry; null when the item involves neither (the default). */
export function itemMeasure(sets: MeasuredSet[], code: string): MeasureKind | null {
  if (loggedMeasure(sets, code, 'height') != null) return 'height';
  if (loggedMeasure(sets, code, 'distance') != null) return 'distance';
  return null;
}

/** The item's measure as one line reads it ("高度 312 cm"), or null when the item involves neither. */
export function measureLine(sets: MeasuredSet[], code: string): string | null {
  const kind = itemMeasure(sets, code);
  if (!kind) return null;
  return measureText(kind, loggedMeasure(sets, code, kind)!);
}
