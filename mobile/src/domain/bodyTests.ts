import { compareISODate, type ISODate } from './dates';
import { parseNumber } from './entry';

import { decimal, localized, tr } from '@/i18n';

/**
 * 体测数据记录: the numbers a lab or a coach hands over once a block — 1RM lifts, the force plate's jump and IMTP
 * numbers, the Keiser peak powers — typed in by hand per day, then plotted against each other over a stretch of days.
 *
 * The presets are the rows of the athlete's own test sheet (ref/training/测力台&Keiser测试数据.pdf, and the test days
 * of ref/period training log.pages). Anything else a test prints can be added on the phone as a custom metric: a
 * name, a unit and which way is better. The list is these presets plus the athlete's rows in `body_test_metric`.
 */

export type BodyTestGroup = 'strength' | 'force' | 'keiser' | 'custom';

export const BODY_TEST_GROUPS: { key: BodyTestGroup; name: string }[] = [
  { key: 'strength', name: '力量' },
  { key: 'force', name: '测力台' },
  { key: 'keiser', name: 'Keiser' },
  { key: 'custom', name: '自定义' },
];
localized([BODY_TEST_GROUPS], 'name');

export type BodyTestMetric = {
  /** Stored in `body_test.metric`; presets are `bt_<code>`, custom metrics `custom:<id>`. */
  code: string;
  group: BodyTestGroup;
  name: string;
  unit: string;
  decimals: number;
  /** Lower is better (a contact time): the change read-out and the best value follow it. */
  lowerIsBetter?: boolean;
};

/** Body-test codes are `bt_`-prefixed: the METRICS registry has its own `sj` and `squat_1rm`, and the history page
 *  picks the body-test branch by code (domain/metrics.ts vs this file). */
const PRESET_PREFIX = 'bt_';

/** The test-sheet presets, in the order the sheet reads. */
export const PRESET_METRICS: BodyTestMetric[] = localized<BodyTestMetric[]>(
  [
    { code: PRESET_PREFIX + 'squat_1rm', group: 'strength', name: '全蹲 1RM', unit: 'kg', decimals: 1 },
    { code: PRESET_PREFIX + 'power_clean_1rm', group: 'strength', name: '高翻 1RM', unit: 'kg', decimals: 1 },
    { code: PRESET_PREFIX + 'bench_1rm', group: 'strength', name: '卧推 1RM', unit: 'kg', decimals: 1 },
    { code: PRESET_PREFIX + 'cmj_free', group: 'force', name: 'CMJ 无摆臂跳高', unit: 'cm', decimals: 1 },
    { code: PRESET_PREFIX + 'cmj_arm', group: 'force', name: 'CMJ 有摆臂跳高', unit: 'cm', decimals: 1 },
    { code: PRESET_PREFIX + 'sj', group: 'force', name: 'SJ 纯向心跳高', unit: 'cm', decimals: 1 },
    { code: PRESET_PREFIX + 'dj30_rsi', group: 'force', name: 'DJ 30 cm RSI', unit: 'm/s', decimals: 2 },
    { code: PRESET_PREFIX + 'dj45_rsi', group: 'force', name: 'DJ 45 cm RSI', unit: 'm/s', decimals: 2 },
    { code: PRESET_PREFIX + 'dj60_rsi', group: 'force', name: 'DJ 60 cm RSI', unit: 'm/s', decimals: 2 },
    { code: PRESET_PREFIX + 'dj_contact_ms', group: 'force', name: 'DJ 触地时间', unit: 'ms', decimals: 0, lowerIsBetter: true },
    { code: PRESET_PREFIX + 'ht_rsi', group: 'force', name: '连续直腿跳 RSI', unit: 'm/s', decimals: 2 },
    { code: PRESET_PREFIX + 'imtp_peak_force', group: 'force', name: 'IMTP 峰值力', unit: 'N', decimals: 0 },
    { code: PRESET_PREFIX + 'imtp_200ms', group: 'force', name: 'IMTP 200 ms 力', unit: 'N', decimals: 0 },
    { code: PRESET_PREFIX + 'eur', group: 'force', name: 'EUR（CMJ ÷ SJ）', unit: '×', decimals: 2 },
    { code: PRESET_PREFIX + 'dsi', group: 'force', name: 'DSI', unit: '×', decimals: 2 },
    { code: PRESET_PREFIX + 'keiser_squat_power', group: 'keiser', name: 'Keiser 深蹲峰值功率', unit: 'W', decimals: 0 },
    { code: PRESET_PREFIX + 'keiser_calf_power', group: 'keiser', name: 'Keiser 小腿峰值功率', unit: 'W', decimals: 0 },
  ],
  'name',
);

/** A metric the athlete typed in themselves (db table `body_test_metric`). */
export type CustomMetric = { id: number; name: string; unit: string; decimals: number; lowerIsBetter: boolean };

const CUSTOM_PREFIX = 'custom:';
export const customCode = (id: number) => `${CUSTOM_PREFIX}${id}`;

/** The custom metric id behind a code, or null for a preset. */
export function customId(code: string): number | null {
  if (!code.startsWith(CUSTOM_PREFIX)) return null;
  const id = Number(code.slice(CUSTOM_PREFIX.length));
  return Number.isInteger(id) && id > 0 ? id : null;
}

/** A custom metric in the same shape as a preset. */
export function customAsMetric(m: CustomMetric): BodyTestMetric {
  return { code: customCode(m.id), group: 'custom', name: m.name, unit: m.unit, decimals: m.decimals, lowerIsBetter: m.lowerIsBetter };
}

/** Every metric there is to record: the presets, then this athlete's own. */
export function bodyTestMetrics(custom: CustomMetric[]): BodyTestMetric[] {
  return [...PRESET_METRICS, ...custom.map(customAsMetric)];
}

export function metricOf(code: string, custom: CustomMetric[]): BodyTestMetric | null {
  return bodyTestMetrics(custom).find((m) => m.code === code) ?? null;
}

/** Whether a code in the URL belongs to a body test: a preset, or one of the athlete's own (`custom:<id>`). */
export function isBodyTestCode(code: string): boolean {
  return PRESET_METRICS.some((m) => m.code === code) || customId(code) != null;
}

/** A value no body test reaches: past this the athlete mistyped. */
export const BODY_TEST_MAX = 10000;

/** "140.5 kg", "2925 W". */
export function formatBodyTest(metric: BodyTestMetric, value: number): string {
  const v = decimal(value, metric.decimals);
  return metric.unit ? `${v} ${metric.unit}` : v;
}

/** A typed value for one metric: blank clears that day's record. */
export function parseBodyTest(text: string, metric: BodyTestMetric): { ok: true; value: number | null } | { ok: false; problem: string } {
  const raw = text.trim();
  if (raw === '') return { ok: true, value: null };
  const n = parseNumber(raw);
  if (n == null) return { ok: false, problem: tr('{name}要填一个数', { name: metric.name }) };
  if (n <= 0 || n > BODY_TEST_MAX) {
    return { ok: false, problem: tr('{name}要在 0–{MAX} {unit} 之间，检查一下输入', { name: metric.name, MAX: BODY_TEST_MAX, unit: metric.unit }) };
  }
  const round = Math.round(n * 10 ** metric.decimals) / 10 ** metric.decimals;
  return { ok: true, value: round };
}

/** Why a new custom metric can't be added, or null when it can. */
export function customMetricProblem(name: string, unit: string, custom: CustomMetric[]): string | null {
  const n = name.trim();
  if (!n) return tr('给这个指标起个名字');
  if ([...n].length > 12) return tr('名字短一点，最多 12 个字');
  if ([...unit.trim()].length > 6) return tr('单位最多 6 个字');
  const lower = n.toLowerCase();
  const taken = [...PRESET_METRICS.map((m) => m.name), ...custom.map((m) => m.name)].some((x) => x.trim().toLowerCase() === lower);
  return taken ? tr('已经有叫「{name}」的指标了', { name: n }) : null;
}

/** A recorded number: one athlete, one day, one metric. */
export type BodyTestRow = { date: ISODate; metric: string; value: number };

export type BodyTestSeries = { metric: BodyTestMetric; points: { date: ISODate; value: number }[] };

/** One series per picked metric over the days `from`…`to`, oldest first; metrics with no record in range are left out. */
export function bodyTestSeries(rows: BodyTestRow[], metrics: BodyTestMetric[], from: ISODate, to: ISODate): BodyTestSeries[] {
  const out: BodyTestSeries[] = [];
  for (const metric of metrics) {
    const points = rows
      .filter((r) => r.metric === metric.code && r.date >= from && r.date <= to)
      .sort((a, b) => compareISODate(a.date, b.date))
      .map((r) => ({ date: r.date, value: r.value }));
    if (points.length > 0) out.push({ metric, points });
  }
  return out;
}

export type SeriesChange = { first: number; last: number; delta: number; pct: number | null; best: number };

/** Where a series went: first and last value, the change and its percentage, and the best value it reached. */
export function seriesChange(s: BodyTestSeries): SeriesChange | null {
  const pts = s.points;
  if (pts.length === 0) return null;
  const first = pts[0].value;
  const last = pts[pts.length - 1].value;
  const values = pts.map((p) => p.value);
  return {
    first,
    last,
    delta: last - first,
    pct: first !== 0 ? ((last - first) / first) * 100 : null,
    best: s.metric.lowerIsBetter ? Math.min(...values) : Math.max(...values),
  };
}

/** The earliest day recorded, or null without records: the start of 「全部」. */
export function firstBodyTestDate(rows: BodyTestRow[]): ISODate | null {
  return rows.reduce<ISODate | null>((min, r) => (min == null || r.date < min ? r.date : min), null);
}

export type BodyTestDay = { date: ISODate; entries: { metric: BodyTestMetric; value: number }[] };

/**
 * The recorded days, newest first, each with its numbers in the metric list's order. A metric that was deleted
 * (a removed custom one) is dropped rather than shown without a name.
 */
export function bodyTestDays(rows: BodyTestRow[], metrics: BodyTestMetric[]): BodyTestDay[] {
  const byDate = new Map<ISODate, Map<string, number>>();
  for (const r of rows) {
    let day = byDate.get(r.date);
    if (!day) {
      day = new Map();
      byDate.set(r.date, day);
    }
    day.set(r.metric, r.value);
  }
  return [...byDate.keys()]
    .sort((a, b) => compareISODate(b, a))
    .map((date) => {
      const day = byDate.get(date)!;
      return { date, entries: metrics.filter((m) => day.has(m.code)).map((metric) => ({ metric, value: day.get(metric.code)! })) };
    })
    .filter((d) => d.entries.length > 0);
}

export type BodyTestLatest = { metric: BodyTestMetric; last: number; date: ISODate; count: number };

/**
 * The body-test metrics that have records, in the metric list's order (力量, 测力台, Keiser, then the athlete's own),
 * each with its newest reading and how many readings there are. The history tab lists these as rows.
 */
export function bodyTestLatest(rows: BodyTestRow[], metrics: BodyTestMetric[]): BodyTestLatest[] {
  const byMetric = new Map<string, { last: number; date: ISODate; count: number }>();
  for (const r of rows) {
    const cur = byMetric.get(r.metric);
    if (!cur) byMetric.set(r.metric, { last: r.value, date: r.date, count: 1 });
    else {
      cur.count += 1;
      if (r.date >= cur.date) {
        cur.date = r.date;
        cur.last = r.value;
      }
    }
  }
  return metrics.flatMap((metric) => {
    const hit = byMetric.get(metric.code);
    return hit ? [{ metric, last: hit.last, date: hit.date, count: hit.count }] : [];
  });
}

