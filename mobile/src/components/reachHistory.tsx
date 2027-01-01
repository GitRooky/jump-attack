import { router, Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { TrendChart } from '@/components/TrendChart';
import { Card, Chip, Empty, LoadFailed, Loading } from '@/components/ui';
import { addDays, shortDate, type ISODate } from '@/domain/dates';
import { reachMetric, reachSeries } from '@/domain/reach';
import { decimal, tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { cachedReachDays, type ReachDay } from '@/state/dbCache';
import { useSyncEpoch } from '@/state/sync';
import { todayISO } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, fonts, text } from '@/theme';

const RANGES: (number | 'all')[] = [30, 90, 180, 365, 'all'];
const dayLabel = (date: ISODate) => shortDate(date).split(' ')[0];

/**
 * One of the four session touch heights (原地 / 一步 / 两步 / 三步助跑) over time, in the history tab's metric page. The
 * numbers are logged with the session (workout.reach), not as a separate test, so they are read from the workouts
 * (db/training.ts `listReachDays`) instead of test_session.
 */
export function ReachMetricHistory({ code }: { code: string }) {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const today = todayISO();
  const [days, setDays] = useState<number | 'all'>('all');

  const load = useCallback(() => cachedReachDays(db, current!.id, syncEpoch), [db, current, syncEpoch]);
  const { data, error, reload } = useAsyncLoad<ReachDay[]>({
    enabled: current != null,
    scopeKey: current?.id ?? null,
    cacheKey: current ? `reachDays:${current.id}` : null,
    db,
    syncEpoch,
    load,
  });

  const metric = reachMetric(code);
  const all = useMemo(() => (metric && data ? reachSeries(data, metric.key) : []), [data, metric]);
  const from: ISODate = days === 'all' ? (all[0]?.date ?? today) : addDays(today, 1 - days);
  const points = useMemo(() => all.filter((p) => p.date >= from && p.date <= today), [all, from, today]);

  if (error) return <LoadFailed title={tr('历史没加载出来')} error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!metric) return <Empty title={tr('找不到这个指标')} />;

  const latest = points.at(-1) ?? null;
  const first = points[0] ?? null;
  const delta = latest && first ? latest.value - first.value : null;
  const newestFirst = [...points].reverse();

  return (
    <>
      <Stack.Screen options={{ title: metric.name }} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Text style={styles.count}>{tr('{length} 次记录', { length: points.length })}</Text>
          {latest && (
            <>
              <View style={styles.headline}>
                <Text style={[styles.big, { color: metric.color }]}>{decimal(latest.value, metric.decimals)}</Text>
                <Text style={styles.unit}>{metric.unit}</Text>
                {delta != null && delta !== 0 && (
                  <Text style={[styles.change, { color: delta > 0 ? colors.good : colors.warn }]}>
                    {tr('首次以来 {p}{delta} {unit}', {
                      p: delta > 0 ? '+' : '−',
                      delta: decimal(Math.abs(delta), metric.decimals),
                      unit: metric.unit,
                    })}
                  </Text>
                )}
              </View>
              <TrendChart
                points={points.map((p) => ({ label: dayLabel(p.date), value: p.value, display: decimal(p.value, metric.decimals) }))}
                color={metric.color}
                height={200}
              />
              <Text style={text.caption}>{tr('{from} – {to}，{n} 次记录', { from: shortDate(from), to: shortDate(today), n: points.length })}</Text>
            </>
          )}
        </View>

        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('区间')}</Text>
          <View style={styles.chips}>
            {RANGES.map((n) => (
              <Chip
                key={String(n)}
                label={n === 'all' ? tr('全部') : tr('最近 {n} 天', { n })}
                selected={days === n}
                onPress={() => setDays(n)}
                color={metric.color}
              />
            ))}
          </View>
        </Card>

        {points.length === 0 ? (
          <Empty title={tr('这段区间里没有记录')} hint={tr('换一个大一点的区间；在当天的训练页里可以补记。')} />
        ) : (
          <>
            <View style={styles.tableRow}>
              <Text style={[styles.headCell, styles.dateCol]}>{tr('日期')}</Text>
              <Text style={[styles.headCell, styles.col, styles.right]}>{tr('成绩')}</Text>
              <Text style={[styles.headCell, styles.col, styles.right]}>{tr('较上次')}</Text>
            </View>
            {newestFirst.map((p, i) => {
              const prev = newestFirst[i + 1]?.value ?? null;
              const d = prev == null ? null : p.value - prev;
              return (
                <Pressable
                  key={p.date}
                  accessibilityRole="button"
                  accessibilityLabel={tr('改 {date}', { date: shortDate(p.date) })}
                  onPress={() => router.push({ pathname: '/workout/[date]', params: { date: p.date } })}
                  style={styles.tableRow}
                >
                  <Text style={[styles.dateCell, styles.dateCol]}>{shortDate(p.date)}</Text>
                  <Text style={[styles.valueCell, styles.col, styles.right]}>
                    {decimal(p.value, metric.decimals)} {metric.unit}
                  </Text>
                  <Text
                    style={[
                      styles.valueCell,
                      styles.col,
                      styles.right,
                      { color: d == null || d === 0 ? colors.textMuted : d > 0 ? colors.good : colors.warn },
                    ]}
                  >
                    {d == null ? '—' : `${d >= 0 ? '+' : '−'}${decimal(Math.abs(d), metric.decimals)}`}
                  </Text>
                </Pressable>
              );
            })}
          </>
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingTop: 4, gap: 12 },
  header: { gap: 6 },
  count: { color: colors.textMuted, fontSize: 13 },
  headline: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  big: { fontFamily: fonts.numericBold, fontSize: 40, lineHeight: 44, fontVariant: ['tabular-nums'] },
  unit: { color: colors.textMuted, fontSize: 15 },
  change: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  headCell: { color: colors.textMuted, fontSize: 12 },
  dateCol: { flex: 1.4 },
  col: { flex: 1 },
  dateCell: { color: colors.text, fontSize: 14, fontVariant: ['tabular-nums'] },
  valueCell: { color: colors.text, fontFamily: fonts.numeric, fontSize: 15, fontVariant: ['tabular-nums'] },
  right: { textAlign: 'right' },
});
