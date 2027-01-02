import {
  bodyTestDays,
  bodyTestMetrics,
  bodyTestSeries,
  customAsMetric,
  customCode,
  customId,
  customMetricProblem,
  firstBodyTestDate,
  formatBodyTest,
  isBodyTestCode,
  metricOf,
  parseBodyTest,
  PRESET_METRICS,
  seriesChange,
  type BodyTestRow,
  type CustomMetric,
} from '../bodyTests';
import { getMetric } from '../metrics';

const bench = PRESET_METRICS.find((m) => m.code === 'bt_bench_1rm')!;
const hop = PRESET_METRICS.find((m) => m.code === 'bt_ht_rsi')!;
const power: CustomMetric = { id: 7, name: '杠铃深蹲跳峰值功率', unit: 'W', decimals: 1, lowerIsBetter: false };
/** A metric of the athlete's own that is better lower: a landing time, in ms. */
const landing: CustomMetric = { id: 9, name: '落地时间', unit: 'ms', decimals: 0, lowerIsBetter: true };
const contact = customAsMetric(landing);

describe('the body-test metrics', () => {
  it('has one code and one name per preset, and covers the three families of the test sheet', () => {
    expect(PRESET_METRICS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(PRESET_METRICS.map((m) => m.code)).size).toBe(PRESET_METRICS.length);
    expect(new Set(PRESET_METRICS.map((m) => m.name)).size).toBe(PRESET_METRICS.length);
    for (const group of ['strength', 'force', 'keiser']) expect(PRESET_METRICS.some((m) => m.group === group)).toBe(true);
    // The jumps (CMJ, SJ, DJ with its contact time), the squat 1RM and the EUR are metrics of their own, recorded once.
    for (const gone of ['bt_cmj_free', 'bt_cmj_arm', 'bt_sj', 'bt_dj30_rsi', 'bt_dj45_rsi', 'bt_dj60_rsi', 'bt_dj_contact_ms', 'bt_squat_1rm', 'bt_eur']) {
      expect(PRESET_METRICS.some((m) => m.code === gone)).toBe(false);
    }
    // Nothing left here is better lower: the contact times moved to the drop jump trials.
    expect(PRESET_METRICS.filter((m) => m.lowerIsBetter).map((m) => m.code)).toEqual([]);
  });

  it('keeps its codes out of the app’s metric registry, which has the jumps and the squat 1RM', () => {
    for (const m of PRESET_METRICS) expect(m.code.startsWith('bt_')).toBe(true);
    expect(PRESET_METRICS.filter((m) => getMetric(m.code) != null)).toEqual([]);
    // The history page routes by code, so the two sets must not overlap.
    expect(isBodyTestCode('bt_bench_1rm')).toBe(true);
    expect(isBodyTestCode('custom:3')).toBe(true);
    expect(isBodyTestCode('squat_1rm')).toBe(false);
    expect(isBodyTestCode('sj')).toBe(false);
    expect(isBodyTestCode('cmj')).toBe(false);
    expect(isBodyTestCode('dj_rsi')).toBe(false);
  });

  it('lists the athlete’s own metrics after the presets, and finds them by code', () => {
    expect(bodyTestMetrics([power]).at(-1)).toEqual(customAsMetric(power));
    expect(customCode(7)).toBe('custom:7');
    expect(customId('custom:7')).toBe(7);
    expect(customId('bt_bench_1rm')).toBeNull();
    expect(customId('custom:abc')).toBeNull();
    expect(metricOf('custom:7', [power])?.name).toBe(power.name);
    expect(metricOf('nope', [power])).toBeNull();
  });

  it('reads typed numbers, a comma decimal too, and clears on blank', () => {
    expect(parseBodyTest('142,5', bench)).toEqual({ ok: true, value: 142.5 });
    expect(parseBodyTest('  ', bench)).toEqual({ ok: true, value: null });
    expect(parseBodyTest('294', contact)).toEqual({ ok: true, value: 294 });
    // Rounded to the metric's own decimals.
    expect(parseBodyTest('1.2345', PRESET_METRICS.find((m) => m.code === 'bt_dsi')!)).toEqual({ ok: true, value: 1.23 });
  });

  it('turns away what no body test could be', () => {
    expect(parseBodyTest('abc', bench)).toEqual({ ok: false, problem: '卧推 1RM要填一个数' });
    expect(parseBodyTest('0', bench).ok).toBe(false);
    expect(parseBodyTest('-5', bench).ok).toBe(false);
    expect(parseBodyTest('99999', bench)).toEqual({ ok: false, problem: '卧推 1RM要在 0–10000 kg 之间，检查一下输入' });
  });

  it('keeps custom metric names short, unique and non-empty', () => {
    expect(customMetricProblem('', '', [])).toBe('给这个指标起个名字');
    expect(customMetricProblem('一二三四五六七八九十一二三', '', [])).toBe('名字短一点，最多 12 个字');
    expect(customMetricProblem('深蹲跳', '瓦特瓦特瓦特瓦特', [])).toBe('单位最多 6 个字');
    // A preset's name and an existing custom one are both taken.
    expect(customMetricProblem('卧推 1rm', 'kg', [])).toBe('已经有叫「卧推 1rm」的指标了');
    expect(customMetricProblem('杠铃深蹲跳峰值功率', 'W', [power])).toBe('已经有叫「杠铃深蹲跳峰值功率」的指标了');
    expect(customMetricProblem(' 深蹲跳峰值功率 ', 'W', [power])).toBeNull();
  });

  it('writes a value the way the sheet does', () => {
    expect(formatBodyTest(bench, 142.5)).toBe('142.5 kg');
    expect(formatBodyTest(contact, 294)).toBe('294 ms');
  });
});

describe('the body-test series', () => {
  const rows: BodyTestRow[] = [
    { date: '2026-10-28', metric: 'bt_bench_1rm', value: 140 },
    { date: '2026-12-20', metric: 'bt_bench_1rm', value: 145 },
    { date: '2026-12-20', metric: 'bt_ht_rsi', value: 1.43 },
    { date: '2026-11-22', metric: 'bt_bench_1rm', value: 142.5 },
    { date: '2027-01-20', metric: 'bt_bench_1rm', value: 150 },
  ];

  it('takes only the days in range, oldest first, and drops a metric with nothing in range', () => {
    const s = bodyTestSeries(rows, [bench, hop], '2026-10-01', '2026-12-31');
    expect(s.map((x) => x.metric.code)).toEqual(['bt_bench_1rm', 'bt_ht_rsi']);
    expect(s[0].points).toEqual([
      { date: '2026-10-28', value: 140 },
      { date: '2026-11-22', value: 142.5 },
      { date: '2026-12-20', value: 145 },
    ]);
    expect(bodyTestSeries(rows, [bench], '2027-01-01', '2027-01-31')[0].points).toEqual([{ date: '2027-01-20', value: 150 }]);
    expect(bodyTestSeries(rows, [contact], '2026-01-01', '2027-01-01')).toEqual([]);
  });

  it('reads the change from first to last, with the best value the right way round', () => {
    const up = bodyTestSeries(rows, [bench], '2026-10-01', '2026-12-31')[0];
    expect(seriesChange(up)).toEqual({ first: 140, last: 145, delta: 5, pct: (5 / 140) * 100, best: 145 });

    const faster: BodyTestRow[] = [
      { date: '2026-12-01', metric: 'custom:9', value: 294 },
      { date: '2026-12-20', metric: 'custom:9', value: 236 },
    ];
    const down = bodyTestSeries(faster, [contact], '2026-11-01', '2026-12-31')[0];
    expect(seriesChange(down)).toEqual({ first: 294, last: 236, delta: -58, pct: (-58 / 294) * 100, best: 236 });
    expect(seriesChange({ metric: bench, points: [] })).toBeNull();
  });

  it('lists the recorded days newest first with their numbers, and the first day on file', () => {
    const days = bodyTestDays(rows, bodyTestMetrics([]));
    expect(days.map((d) => d.date)).toEqual(['2027-01-20', '2026-12-20', '2026-11-22', '2026-10-28']);
    expect(days[1].entries.map((e) => [e.metric.code, e.value])).toEqual([
      ['bt_bench_1rm', 145],
      ['bt_ht_rsi', 1.43],
    ]);
    // A record whose metric is gone (a deleted custom one) is not shown without a name.
    expect(bodyTestDays([{ date: '2026-12-20', metric: 'custom:99', value: 3 }], bodyTestMetrics([]))).toEqual([]);
    expect(firstBodyTestDate(rows)).toBe('2026-10-28');
    expect(firstBodyTestDate([])).toBeNull();
  });
});
