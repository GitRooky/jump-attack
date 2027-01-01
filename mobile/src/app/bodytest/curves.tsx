import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Line, Polygon, Rect } from 'react-native-svg';

import { MAX_SERIES, MultiLineChart, SERIES_STYLES, type SeriesStyle } from '@/components/MultiLineChart';
import { Button, Card, Chip, LoadFailed, Loading } from '@/components/ui';
import {
  BODY_TEST_GROUPS,
  bodyTestMetrics,
  bodyTestSeries,
  firstBodyTestDate,
  formatBodyTest,
  plotSeries,
  seriesChange,
  type BodyTestSeries,
} from '@/domain/bodyTests';
import { addDays, shortDate, type ISODate } from '@/domain/dates';
import { decimal, tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import type { BodyTestData } from '@/state/bodyTest';
import { cachedBodyTest } from '@/state/dbCache';
import { useSyncEpoch } from '@/state/sync';
import { todayISO } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, text } from '@/theme';

const RANGES: (number | 'all')[] = [30, 90, 180, 365, 'all'];

/**
 * 体测曲线: pick a stretch of days and the metrics to compare, press 绘制曲线, and the chosen metrics are drawn on one
 * chart — each with its own colour, dash pattern and marker shape (components/MultiLineChart.tsx). Metrics in
 * different units share no scale, so the whole picture is then each series as a percentage of its first value in
 * range (domain/bodyTests.ts `plotSeries`); the raw numbers stay in the legend and the summary under the chart.
 */
export default function BodyTestCurvesScreen() {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const today = todayISO();
  const [days, setDays] = useState<number | 'all'>(90);
  const [picked, setPicked] = useState<string[]>([]);
  const [drawn, setDrawn] = useState<{ from: ISODate; to: ISODate; codes: string[]; n: number } | null>(null);

  const load = useCallback(() => cachedBodyTest(db, current!.id, syncEpoch), [db, current, syncEpoch]);
  const { data, error, reload } = useAsyncLoad<BodyTestData>({
    enabled: current != null,
    scopeKey: current?.id ?? null,
    db,
    syncEpoch,
    load,
  });

  const metrics = useMemo(() => bodyTestMetrics(data?.custom ?? []), [data]);
  const earliest = useMemo(() => firstBodyTestDate(data?.rows ?? []), [data]);
  const from: ISODate = days === 'all' ? (earliest ?? today) : addDays(today, 1 - days);

  // What the chart shows is fixed when 绘制曲线 is pressed, so ticking another metric afterwards doesn't redraw it.
  const series: BodyTestSeries[] = useMemo(() => {
    if (!data || !drawn) return [];
    const pickedMetrics = metrics.filter((m) => drawn.codes.includes(m.code));
    return bodyTestSeries(data.rows, pickedMetrics, drawn.from, drawn.to);
  }, [data, drawn, metrics]);
  const plot = useMemo(() => plotSeries(series), [series]);

  const toggle = (code: string) =>
    setPicked((cur) => (cur.includes(code) ? cur.filter((c) => c !== code) : cur.length >= MAX_SERIES ? cur : [...cur, code]));

  if (error) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <LoadFailed title={tr('体测记录没加载出来')} error={error} onRetry={reload} />
      </SafeAreaView>
    );
  }
  if (!data) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <Loading />
      </SafeAreaView>
    );
  }

  const groups = BODY_TEST_GROUPS.map((g) => ({ ...g, items: metrics.filter((m) => m.group === g.key) })).filter((g) => g.items.length > 0);
  const drawnFrom = drawn?.from ?? from;
  const drawnTo = drawn?.to ?? today;


  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('区间')}</Text>
          <View style={styles.chips}>
            {RANGES.map((n) => (
              <Chip
                key={String(n)}
                label={n === 'all' ? tr('全部') : tr('最近 {n} 天', { n })}
                selected={days === n}
                onPress={() => setDays(n)}
                color={colors.accent}
              />
            ))}
          </View>
          <Text style={text.caption}>{tr('{from} – {to}', { from: shortDate(from), to: shortDate(today) })}</Text>
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('指标（最多 {n} 个）', { n: MAX_SERIES })}</Text>
          {groups.map((g) => (
            <View key={g.key} style={{ gap: 6 }}>
              <Text style={text.caption}>{g.name}</Text>
              <View style={styles.chips}>
                {g.items.map((m) => (
                  <Chip key={m.code} label={m.name} selected={picked.includes(m.code)} onPress={() => toggle(m.code)} />
                ))}
              </View>
            </View>
          ))}
          <Button
            label={tr('绘制曲线')}
            onPress={() => setDrawn({ from, to: today, codes: picked, n: (drawn?.n ?? 0) + 1 })}
            disabled={picked.length === 0}
          />
        </Card>

        {drawn && (
          <Card style={{ gap: 10 }}>
            <Text style={text.section}>{tr('曲线')}</Text>
            {plot.series.length === 0 ? (
              <Text style={text.muted}>{tr('这段区间里，选中的指标没有记录。')}</Text>
            ) : (
              <>
                <MultiLineChart
                  series={plot.series.map((s, i) => ({
                    key: s.metric.code,
                    label: s.metric.name,
                    style: SERIES_STYLES[i % SERIES_STYLES.length],
                    points: s.points.map((p) => ({ date: p.date, plot: p.plot, value: p.value })),
                  }))}
                  from={drawn.from}
                  to={drawn.to}
                  mode={plot.mode}
                />
                {plot.mode === 'percent' && (
                  <Text style={text.caption}>{tr('单位不一样，纵轴是各指标相对区间内第一次的百分比（第一次 = 100）。')}</Text>
                )}
                {series.map((s, i) => (
                  <LegendRow key={s.metric.code} series={s} style={SERIES_STYLES[i % SERIES_STYLES.length]} />
                ))}
              </>
            )}
          </Card>
        )}

        {drawn && series.length > 0 && (
          <Card style={{ gap: 8 }}>
            <Text style={text.section}>{tr('变化')}</Text>
            <Text style={text.caption}>{tr('{from} – {to}', { from: shortDate(drawnFrom), to: shortDate(drawnTo) })}</Text>
            {series.map((s) => {
              const c = seriesChange(s);
              if (!c) return null;
              const up = c.delta > 0;
              const good = s.metric.lowerIsBetter ? !up : up;
              return (
                <View key={s.metric.code} style={styles.changeRow}>
                  <Text style={[text.body, { flex: 1 }]} numberOfLines={1}>
                    {s.metric.name}
                  </Text>
                  <Text style={text.caption}>
                    {formatBodyTest(s.metric, c.first)} → {formatBodyTest(s.metric, c.last)}
                  </Text>
                  <Text style={[styles.delta, { color: c.delta === 0 ? colors.textMuted : good ? colors.good : colors.warn }]}>
                    {c.delta > 0 ? '+' : c.delta < 0 ? '−' : ''}
                    {decimal(Math.abs(c.delta), s.metric.decimals)}
                    {c.pct != null && c.delta !== 0 ? ` (${c.pct > 0 ? '+' : '−'}${decimal(Math.abs(c.pct), 1)}%)` : ''}
                  </Text>
                </View>
              );
            })}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

/** One line of the legend: the line's own dash and marker, its name, and where it ended up. */
function LegendRow({ series, style }: { series: BodyTestSeries; style: SeriesStyle }) {
  const last = series.points[series.points.length - 1];
  const n = series.points.length;
  return (
    <View style={styles.legendRow}>
      <Svg width={34} height={14}>
        <Line x1={0} x2={34} y1={7} y2={7} stroke={style.color} strokeWidth={2.5} strokeDasharray={style.dash} strokeLinecap="round" />
        <SwatchMarker style={style} x={17} y={7} />
      </Svg>
      <Text style={[text.body, { flex: 1 }]} numberOfLines={1}>
        {series.metric.name}
      </Text>
      <Text style={text.caption}>{tr('{n} 次 · 最新 {v}', { n, v: formatBodyTest(series.metric, last.value) })}</Text>
    </View>
  );
}

function SwatchMarker({ style, x, y }: { style: SeriesStyle; x: number; y: number }) {
  const r = 3.5;
  if (style.marker === 'circle') return <Circle cx={x} cy={y} r={r} fill={colors.surface} stroke={style.color} strokeWidth={2} />;
  if (style.marker === 'square') return <Rect x={x - r} y={y - r} width={2 * r} height={2 * r} fill={colors.surface} stroke={style.color} strokeWidth={2} />;
  const points =
    style.marker === 'triangle' ? `${x},${y - r - 1} ${x - r - 1},${y + r} ${x + r + 1},${y + r}` : `${x},${y - r - 1} ${x + r + 1},${y} ${x},${y + r + 1} ${x - r - 1},${y}`;
  return <Polygon points={points} fill={colors.surface} stroke={style.color} strokeWidth={2} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  changeRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  delta: { fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
