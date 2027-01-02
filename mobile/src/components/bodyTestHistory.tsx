import { router, Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { DayField } from '@/components/DayField';
import { TrendChart } from '@/components/TrendChart';
import { Button, Card, Chip, Empty, LoadFailed, Loading } from '@/components/ui';
import { saveBodyTestDay } from '@/db/bodyTest';
import { formatBodyTest, metricOf, parseBodyTest, seriesChange, type BodyTestMetric, type BodyTestRow } from '@/domain/bodyTests';
import { addDays, shortDate, type ISODate } from '@/domain/dates';
import { decimal, tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import type { BodyTestData } from '@/state/bodyTest';
import { bumpDbVersion, cachedBodyTest } from '@/state/dbCache';
import { useSyncEpoch } from '@/state/sync';
import { todayISO } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, fonts, radius, text } from '@/theme';

const RANGES: (number | 'all')[] = [30, 90, 180, 365, 'all'];
const dayLabel = (date: ISODate) => shortDate(date).split(' ')[0];

/** One recorded day with the change against the reading before it. */
type Point = { date: ISODate; value: number; prev: number | null };

function pointsOf(rows: BodyTestRow[]): Point[] {
  const sorted = [...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return sorted.map((r, i) => ({ date: r.date, value: r.value, prev: i > 0 ? sorted[i - 1].value : null }));
}

/**
 * A body-test metric's history, shown in the history tab's metric page (app/history/[metric].tsx) the way the other
 * metrics are: the latest reading, its trend over a stretch of days, where it started and ended, and every reading
 * listed with how much it moved. The numbers come from `body_test` (domain/bodyTests.ts), not from test_result.
 */
export function BodyTestMetricHistory({ code }: { code: string }) {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const today = todayISO();
  const [days, setDays] = useState<number | 'all'>('all');

  const load = useCallback(() => cachedBodyTest(db, current!.id, syncEpoch), [db, current, syncEpoch]);
  const { data, error, reload } = useAsyncLoad<BodyTestData>({
    enabled: current != null,
    scopeKey: current?.id ?? null,
    cacheKey: current ? `bodyMetric:${current.id}:${code}` : null,
    db,
    syncEpoch,
    load,
  });

  const metric = useMemo(() => (data ? metricOf(code, data.custom) : null), [data, code]);
  const all = useMemo(() => pointsOf((data?.rows ?? []).filter((r) => r.metric === code)), [data, code]);
  const from: ISODate = days === 'all' ? (all[0]?.date ?? today) : addDays(today, 1 - days);
  const inRange = useMemo(() => all.filter((p) => p.date >= from && p.date <= today), [all, from, today]);

  if (error) return <LoadFailed title={tr('历史没加载出来')} error={error} onRetry={reload} />;
  if (!data) return <Loading />;
  if (!metric) return <Empty title={tr('找不到这个指标')} />;

  return (
    <>
      <Stack.Screen options={{ title: metric.name }} />
      <BodyTestCurve
        metric={metric}
        points={inRange}
        today={today}
        from={from}
        days={days}
        onDays={setDays}
        entry={<BodyTestEntry metric={metric} onSaved={reload} />}
      />
    </>
  );
}

/**
 * 记一次: one more reading of this metric, on the day it was measured — the same `body_test` row the day-by-day form
 * writes, so the row can be typed in from the tests page or the curve without leaving either.
 */
function BodyTestEntry({ metric, onSaved }: { metric: BodyTestMetric; onSaved: () => void }) {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const today = todayISO();
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState<ISODate>(today);
  const [value, setValue] = useState('');
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function save() {
    if (!current || saving) return;
    const read = parseBodyTest(value, metric);
    if (!read.ok) return setProblem(read.problem);
    if (read.value == null) return setProblem(tr('{name}要填一个数', { name: metric.name }));
    setSaving(true);
    setProblem(null);
    try {
      await saveBodyTestDay(db, current.id, date, { [metric.code]: read.value });
      bumpDbVersion(db);
      setValue('');
      setOpen(false);
      onSaved();
    } catch (e) {
      Alert.alert(tr('保存失败'), String(e));
    } finally {
      setSaving(false);
    }
  }

  if (!open) return <Button label={tr('＋ 记一次')} variant="secondary" onPress={() => setOpen(true)} />;
  return (
    <Card style={{ gap: 10 }}>
      <Text style={text.section}>{tr('记一次')}</Text>
      <DayField date={date} onChange={setDate} max={today} caption={date === today ? tr('今天') : date} />
      <View style={styles.entryRow}>
        <TextInput
          accessibilityLabel={tr('{name} 的数值', { name: metric.name })}
          value={value}
          onChangeText={(v) => {
            setValue(v);
            setProblem(null);
          }}
          keyboardType="decimal-pad"
          placeholder="—"
          placeholderTextColor={colors.textFaint}
          style={styles.entryInput}
        />
        {metric.unit ? <Text style={text.caption}>{metric.unit}</Text> : null}
        <Button label={saving ? tr('保存中') : tr('保存')} onPress={() => void save()} busy={saving} disabled={value.trim() === ''} style={styles.entrySave} />
      </View>
      {problem && <Text style={[text.caption, { color: colors.warn }]}>{problem}</Text>}
      <Button label={tr('取消')} variant="ghost" onPress={() => setOpen(false)} />
    </Card>
  );
}

/** The page itself: range chips, the metric's own numbers drawn over them, and every reading listed. */
function BodyTestCurve({
  metric,
  points,
  today,
  from,
  days,
  onDays,
  entry,
}: {
  metric: BodyTestMetric;
  points: Point[];
  today: ISODate;
  from: ISODate;
  days: number | 'all';
  onDays: (d: number | 'all') => void;
  /** 记一次: the form for one more reading, under the header. */
  entry: ReactNode;
}) {
  const latest = points.at(-1)!;
  const change = points.length > 0 ? seriesChange({ metric, points: points.map(({ date, value }) => ({ date, value })) }) : null;
  const chartPoints = points.map((p) => ({ label: dayLabel(p.date), value: p.value, display: decimal(p.value, metric.decimals) }));
  const newestFirst = [...points].reverse();
  const good = change != null && change.delta !== 0 && (metric.lowerIsBetter ? change.delta < 0 : change.delta > 0);

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={styles.header}>
        <Text style={styles.count}>{tr('{length} 次记录', { length: points.length })}</Text>
        {points.length > 0 ? (
          <>
            <View style={styles.headline}>
              <Text style={styles.big}>{decimal(latest.value, metric.decimals)}</Text>
              {metric.unit ? <Text style={styles.unit}>{metric.unit}</Text> : null}
              {change!.delta !== 0 && (
                <Text style={[styles.change, { color: good ? colors.good : colors.warn }]}>
                  {tr('首次以来 {p}{delta} {unit}', {
                    p: change!.delta > 0 ? '+' : '−',
                    delta: decimal(Math.abs(change!.delta), metric.decimals),
                    unit: metric.unit,
                  })}
                </Text>
              )}
            </View>
            <TrendChart points={chartPoints} color={colors.accent} height={200} />
            <Text style={text.caption}>{tr('{from} – {to}，{n} 次记录', { from: shortDate(from), to: shortDate(today), n: points.length })}</Text>
          </>
        ) : null}
      </View>

      {entry}

      <Card style={{ gap: 10 }}>
        <Text style={text.section}>{tr('区间')}</Text>
        <View style={styles.chips}>
          {RANGES.map((n) => (
            <Chip key={String(n)} label={n === 'all' ? tr('全部') : tr('最近 {n} 天', { n })} selected={days === n} onPress={() => onDays(n)} color={colors.accent} />
          ))}
        </View>
      </Card>

      {points.length === 0 ? (
        <Empty title={tr('这段区间里没有记录')} hint={tr('换一个大一点的区间，或者点上面的「＋ 记一次」补一条。')} />
      ) : (
        <>
          <Card style={{ gap: 6 }}>
            <Text style={text.section}>{tr('变化')}</Text>
            <Text style={text.body}>{tr('{first} → {last}', { first: formatBodyTest(metric, change!.first), last: formatBodyTest(metric, change!.last) })}</Text>
            {change!.delta !== 0 && (
              <Text style={[text.muted, { color: good ? colors.good : colors.warn }]}>
                {tr('{up} {delta}', { up: change!.delta > 0 ? tr('多了') : tr('少了'), delta: formatBodyTest(metric, Math.abs(change!.delta)) })}
              </Text>
            )}
            {change!.pct != null && change!.delta !== 0 && <Text style={text.caption}>{tr('相对第一次 {pct}%', { pct: decimal(Math.abs(change!.pct), 1) })}</Text>}
            <Text style={text.caption}>{tr('最好的一次 {best}。', { best: formatBodyTest(metric, change!.best) })}</Text>
          </Card>

          <View style={styles.tableRow}>
            <Text style={[styles.headCell, styles.dateCol]}>{tr('日期')}</Text>
            <Text style={[styles.headCell, styles.col, styles.right]}>{tr('成绩')}</Text>
            <Text style={[styles.headCell, styles.col, styles.right]}>{tr('较上次')}</Text>
          </View>
          {newestFirst.map((p) => {
            const d = p.prev == null ? null : p.value - p.prev;
            const up = d != null && d > 0;
            return (
              <View key={p.date} style={styles.tableRow}>
                <Text style={[styles.dateCell, styles.dateCol]}>{shortDate(p.date)}</Text>
                <Text style={[styles.valueCell, styles.col, styles.right]}>
                  {decimal(p.value, metric.decimals)} {metric.unit}
                </Text>
                <Text style={[styles.valueCell, styles.col, styles.right, { color: d == null || d === 0 ? colors.textMuted : up === !metric.lowerIsBetter ? colors.good : colors.warn }]}>
                  {d == null ? '—' : `${d >= 0 ? '+' : '−'}${decimal(Math.abs(d), metric.decimals)}`}
                </Text>
              </View>
            );
          })}
        </>
      )}

      {/* The numbers are typed in day by day on the body-test log, and cleared there too. */}
      <Button label={tr('去「体测数据记录」记或改')} variant="secondary" onPress={() => router.push('/bodytest')} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingTop: 4, gap: 12 },
  header: { gap: 6 },
  count: { color: colors.textMuted, fontSize: 13 },
  headline: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  big: { color: colors.accent, fontFamily: fonts.numericBold, fontSize: 40, lineHeight: 44, fontVariant: ['tabular-nums'] },
  unit: { color: colors.textMuted, fontSize: 15 },
  change: { fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tableRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  headCell: { color: colors.textMuted, fontSize: 12 },
  dateCol: { flex: 1.4 },
  col: { flex: 1 },
  dateCell: { color: colors.text, fontSize: 14, fontVariant: ['tabular-nums'] },
  entryRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  entryInput: { flex: 1, height: 44, borderRadius: radius.chip, backgroundColor: colors.surfaceRaised, color: colors.text, paddingHorizontal: 12, fontSize: 16, fontFamily: fonts.numeric },
  entrySave: { paddingHorizontal: 18, flex: 0 },
  valueCell: { color: colors.text, fontFamily: fonts.numeric, fontSize: 15, fontVariant: ['tabular-nums'] },
  right: { textAlign: 'right' },
});

