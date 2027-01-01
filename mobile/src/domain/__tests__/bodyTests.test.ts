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
  metricOf,
  parseBodyTest,
  plotSeries,
  PRESET_METRICS,
  seriesChange,
  type BodyTestRow,
  type CustomMetric,
} from '../bodyTests';

const squat = PRESET_METRICS.find((m) => m.code === 'squat_1rm')!;
const contact = PRESET_METRICS.find((m) => m.code === 'dj_contact_ms')!;
const cmj = PRESET_METRICS.find((m) => m.code === 'cmj_free')!;

const power: CustomMetric = { id: 7, name: '杠铃深蹲跳峰值功率', unit: 'W', decimals: 1, lowerIsBetter: false };

describe('the body-test metrics', () => {
  it('has one code and one name per preset, and covers the three families of the test sheet', () => {
    expect(PRESET_METRICS.length).toBeGreaterThan(10);
    expect(new Set(PRESET_METRICS.map((m) => m.code)).size).toBe(PRESET_METRICS.length);
    expect(new Set(PRESET_METRICS.map((m) => m.name)).size).toBe(PRESET_METRICS.length);
    for (const group of ['strength', 'force', 'keiser']) expect(PRESET_METRICS.some((m) => m.group === group)).toBe(true);
    // Only the contact time is better lower.
    expect(PRESET_METRICS.filter((m) => m.lowerIsBetter).map((m) => m.code)).toEqual(['dj_contact_ms']);
  });

  it('lists the athlete’s own metrics after the presets, and finds them by code', () => {
    expect(bodyTestMetrics([power]).at(-1)).toEqual(customAsMetric(power));
    expect(customCode(7)).toBe('custom:7');
    expect(customId('custom:7')).toBe(7);
    expect(customId('squat_1rm')).toBeNull();
    expect(customId('custom:abc')).toBeNull();
    expect(metricOf('custom:7', [power])?.name).toBe(power.name);
    expect(metricOf('nope', [power])).toBeNull();
  });

  it('reads typed numbers, a comma decimal too, and clears on blank', () => {
    expect(parseBodyTest('142,5', squat)).toEqual({ ok: true, value: 142.5 });
    expect(parseBodyTest('  ', squat)).toEqual({ ok: true, value: null });
    expect(parseBodyTest('294', contact)).toEqual({ ok: true, value: 294 });
    // Rounded to the metric's own decimals.
    expect(parseBodyTest('1.2345', PRESET_METRICS.find((m) => m.code === 'dsi')!)).toEqual({ ok: true, value: 1.23 });
  });

  it('turns away what no body test could be', () => {
    expect(parseBodyTest('abc', squat)).toEqual({ ok: false, problem: '全蹲 1RM要填一个数' });
    expect(parseBodyTest('0', squat).ok).toBe(false);
    expect(parseBodyTest('-5', squat).ok).toBe(false);
    expect(parseBodyTest('99999', squat)).toEqual({ ok: false, problem: '全蹲 1RM要在 0–10000 kg 之间，检查一下输入' });
  });

  it('keeps custom metric names short, unique and non-empty', () => {
    expect(customMetricProblem('', '', [])).toBe('给这个指标起个名字');
    expect(customMetricProblem('一二三四五六七八九十一二三', '', [])).toBe('名字短一点，最多 12 个字');
    expect(customMetricProblem('深蹲跳', '瓦特瓦特瓦特瓦特', [])).toBe('单位最多 6 个字');
    // A preset's name and an existing custom one are both taken.
    expect(customMetricProblem('全蹲 1rm', 'kg', [])).toBe('已经有叫「全蹲 1rm」的指标了');
    expect(customMetricProblem('杠铃深蹲跳峰值功率', 'W', [power])).toBe('已经有叫「杠铃深蹲跳峰值功率」的指标了');
    expect(customMetricProblem(' 深蹲跳峰值功率 ', 'W', [power])).toBeNull();
  });

  it('writes a value the way the sheet does', () => {
    expect(formatBodyTest(squat, 142.5)).toBe('142.5 kg');
    expect(formatBodyTest(contact, 294)).toBe('294 ms');
  });
});

describe('the body-test series', () => {
  const rows: BodyTestRow[] = [
    { date: '2026-10-28', metric: 'squat_1rm', value: 140 },
    { date: '2026-12-20', metric: 'squat_1rm', value: 145 },
    { date: '2026-12-20', metric: 'cmj_free', value: 50.5 },
    { date: '2026-11-22', metric: 'squat_1rm', value: 142.5 },
    { date: '2027-01-20', metric: 'squat_1rm', value: 150 },
  ];

  it('takes only the days in range, oldest first, and drops a metric with nothing in range', () => {
    const s = bodyTestSeries(rows, [squat, cmj], '2026-10-01', '2026-12-31');
    expect(s.map((x) => x.metric.code)).toEqual(['squat_1rm', 'cmj_free']);
    expect(s[0].points).toEqual([
      { date: '2026-10-28', value: 140 },
      { date: '2026-11-22', value: 142.5 },
      { date: '2026-12-20', value: 145 },
    ]);
    expect(bodyTestSeries(rows, [squat], '2027-01-01', '2027-01-31')[0].points).toEqual([{ date: '2027-01-20', value: 150 }]);
    expect(bodyTestSeries(rows, [contact], '2026-01-01', '2027-01-01')).toEqual([]);
  });

  it('plots the numbers themselves when every metric shares a unit, and percentages when they do not', () => {
    const same = plotSeries(bodyTestSeries(rows, [squat], '2026-10-01', '2026-12-31'));
    expect(same.mode).toBe('value');
    expect(same.series[0].points.map((p) => p.plot)).toEqual([140, 142.5, 145]);

    const mixed = plotSeries(bodyTestSeries(rows, [squat, cmj], '2026-10-01', '2026-12-31'));
    expect(mixed.mode).toBe('percent');
    expect(mixed.series[0].points.map((p) => Math.round(p.plot))).toEqual([100, 102, 104]);
    // The first value of a series is always the 100 % mark, and the raw number stays on the point.
    expect(mixed.series[1].points).toEqual([{ date: '2026-12-20', value: 50.5, plot: 100 }]);
  });

  it('reads the change from first to last, with the best value the right way round', () => {
    const up = bodyTestSeries(rows, [squat], '2026-10-01', '2026-12-31')[0];
    expect(seriesChange(up)).toEqual({ first: 140, last: 145, delta: 5, pct: (5 / 140) * 100, best: 145 });

    const faster: BodyTestRow[] = [
      { date: '2026-12-01', metric: 'dj_contact_ms', value: 294 },
      { date: '2026-12-20', metric: 'dj_contact_ms', value: 236 },
    ];
    const down = bodyTestSeries(faster, [contact], '2026-11-01', '2026-12-31')[0];
    expect(seriesChange(down)).toEqual({ first: 294, last: 236, delta: -58, pct: (-58 / 294) * 100, best: 236 });
    expect(seriesChange({ metric: squat, points: [] })).toBeNull();
  });

  it('lists the recorded days newest first with their numbers, and the first day on file', () => {
    const days = bodyTestDays(rows, bodyTestMetrics([]));
    expect(days.map((d) => d.date)).toEqual(['2027-01-20', '2026-12-20', '2026-11-22', '2026-10-28']);
    expect(days[1].entries.map((e) => [e.metric.code, e.value])).toEqual([
      ['squat_1rm', 145],
      ['cmj_free', 50.5],
    ]);
    // A record whose metric is gone (a deleted custom one) is not shown without a name.
    expect(bodyTestDays([{ date: '2026-12-20', metric: 'custom:99', value: 3 }], bodyTestMetrics([]))).toEqual([]);
    expect(firstBodyTestDate(rows)).toBe('2026-10-28');
    expect(firstBodyTestDate([])).toBeNull();
  });
});

