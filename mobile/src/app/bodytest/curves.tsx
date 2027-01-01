import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TrendChart } from '@/components/TrendChart';
import { Button, Card, Chip, LoadFailed, Loading } from '@/components/ui';
import {
  BODY_TEST_GROUPS,
  bodyTestMetrics,
  bodyTestSeries,
  firstBodyTestDate,
  formatBodyTest,
  seriesChange,
  type BodyTestMetric,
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
const dayLabel = (date: ISODate) => shortDate(date).split(' ')[0];

/**
 * 体测指标曲线: one metric at a time. Pick a stretch of days and a metric, press 绘制曲线, and its own numbers are
 * drawn over those days (domain/bodyTests.ts `bodyTestSeries`), with where it started, where it ended and its best
 * reading listed underneath.
 */
export default function BodyTestCurveScreen() {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const today = todayISO();
  const [days, setDays] = useState<number | 'all'>(90);
  const [picked, setPicked] = useState<string | null>(null);
  const [drawn, setDrawn] = useState<{ from: ISODate; to: ISODate; code: string; n: number } | null>(null);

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

  // What the chart shows is fixed when 绘制曲线 is pressed, so changing the metric or the range afterwards waits for
  // the next press.
  const series: BodyTestSeries | null = useMemo(() => {
    if (!data || !drawn) return null;
    const metric = metrics.find((m) => m.code === drawn.code);
    if (!metric) return null;
    return bodyTestSeries(data.rows, [metric], drawn.from, drawn.to)[0] ?? null;
  }, [data, drawn, metrics]);
  const metric: BodyTestMetric | null = drawn ? (metrics.find((m) => m.code === drawn.code) ?? null) : null;
  const change = series ? seriesChange(series) : null;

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
  const points =
    series && metric
      ? series.points.map((p) => ({ label: dayLabel(p.date), value: p.value, display: decimal(p.value, metric.decimals) }))
      : [];

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={text.muted}>{tr('选一个指标和一个区间，画它在这段时间里的变化。')}</Text>

        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('区间')}</Text>
          <View style={styles.chips}>
            {RANGES.map((n) => (
              <Chip key={String(n)} label={n === 'all' ? tr('全部') : tr('最近 {n} 天', { n })} selected={days === n} onPress={() => setDays(n)} color={colors.accent} />
            ))}
          </View>
          <Text style={text.caption}>{tr('{from} – {to}', { from: shortDate(from), to: shortDate(today) })}</Text>
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('选指标')}</Text>
          {groups.map((g) => (
            <View key={g.key} style={{ gap: 6 }}>
              <Text style={text.caption}>{g.name}</Text>
              <View style={styles.chips}>
                {g.items.map((m) => (
                  <Chip key={m.code} label={m.name} selected={picked === m.code} onPress={() => setPicked(m.code)} />
                ))}
              </View>
            </View>
          ))}
          <Button
            label={tr('绘制曲线')}
            onPress={() => picked && setDrawn({ from, to: today, code: picked, n: (drawn?.n ?? 0) + 1 })}
            disabled={picked == null}
          />
        </Card>

        {drawn && (
          <Card style={{ gap: 10 }}>
            <Text style={text.section}>{metric ? tr('{name} 的变化', { name: metric.name }) : tr('曲线')}</Text>
            {!series || !metric || !change ? (
              <Text style={text.muted}>{tr('这段区间里，这个指标没有记录。')}</Text>
            ) : (
              <>
                <TrendChart points={points} color={colors.accent} height={200} />
                <Text style={text.caption}>
                  {tr('{from} – {to}，共 {n} 次记录（{unit}）。', { from: shortDate(drawn.from), to: shortDate(drawn.to), n: series.points.length, unit: metric.unit || tr('无量纲') })}
                </Text>
              </>
            )}
          </Card>
        )}

        {drawn && series && metric && change && (
          <Card style={{ gap: 6 }}>
            <Text style={text.section}>{tr('变化')}</Text>
            <Text style={text.body}>
              {tr('{first} → {last}', { first: formatBodyTest(metric, change.first), last: formatBodyTest(metric, change.last) })}
            </Text>
            <Text style={[text.muted, { color: change.delta === 0 ? colors.textMuted : change.delta > 0 === !metric.lowerIsBetter ? colors.good : colors.warn }]}>
              {change.delta === 0
                ? tr('和第一次一样')
                : tr('{up} {delta}', { up: change.delta > 0 ? tr('多了') : tr('少了'), delta: formatBodyTest(metric, Math.abs(change.delta)) })}
            </Text>
            {change.pct != null && change.delta !== 0 && (
              <Text style={text.caption}>{tr('相对第一次 {pct}%', { pct: decimal(Math.abs(change.pct), 1) })}</Text>
            )}
            <Text style={text.caption}>{tr('最好的一次 {best}。', { best: formatBodyTest(metric, change.best) })}</Text>
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

