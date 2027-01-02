import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { PressScale } from '@/components/motion';
import { TrendChart } from '@/components/TrendChart';
import { Card, Chip, Empty, LoadFailed, Loading } from '@/components/ui';
import { addDays, shortDate, type ISODate } from '@/domain/dates';
import {
  exerciseSeries,
  exerciseTotals,
  exerciseUses,
  firstExerciseDate,
  type ExerciseDay,
  type ExerciseSetRow,
  type ExerciseUse,
} from '@/domain/exerciseLoad';
import { measureText } from '@/domain/measures';
import { decimal, tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { cachedExerciseSets } from '@/state/dbCache';
import { useSyncEpoch } from '@/state/sync';
import { todayISO } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, text } from '@/theme';

const RANGES: (number | 'all')[] = [30, 90, 180, 365, 'all'];
const dayLabel = (date: ISODate) => shortDate(date).split(' ')[0];

/**
 * The lines one exercise is read by: its heaviest set, the day's reps and the day's sets — and, for a jump measured
 * over a height or a distance, the day's highest and farthest in cm (domain/measures.ts).
 */
type Dimension = 'load' | 'reps' | 'sets' | 'height' | 'distance';

function points(days: ExerciseDay[], kind: Dimension) {
  return days.flatMap((d) => {
    const value =
      kind === 'load' ? d.loadKg : kind === 'reps' ? d.reps : kind === 'sets' ? d.sets : kind === 'height' ? d.heightCm : d.distanceCm;
    if (value == null) return [];
    return [{ label: dayLabel(d.date), value, display: kind === 'load' || kind === 'height' || kind === 'distance' ? decimal(value, 1) : String(value) }];
  });
}

/** What a picker row reads on its right: the heaviest set ever, plus a height or a distance when one was measured. */
function rowText(u: ExerciseUse): string {
  return (
    (u.loadKg != null ? tr('最重 {v} kg', { v: decimal(u.loadKg, 1) }) : tr('自重')) +
    (u.heightCm != null ? ` · ${measureText('height', u.heightCm)}` : '') +
    (u.distanceCm != null ? ` · ${measureText('distance', u.distanceCm)}` : '')
  );
}

/**
 * 动作负荷: every exercise the athlete has ever logged, most recently used first, and the one picked read across a
 * stretch of days on three lines — the heaviest set (kg), the day's reps and the day's sets — plus the height and
 * distance of a jump that is measured over one, in cm whichever way it was typed in. The sets themselves come from the
 * workout log (`set_log`), so logging a set on the training tab is what feeds this screen.
 */
export default function ExerciseLoadScreen() {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const today = todayISO();
  const [days, setDays] = useState<number | 'all'>(90);
  const [picked, setPicked] = useState<string | null>(null);
  /** Whether the exercise picker's list is open: the rest of the exercises stay behind a tap. */
  const [open, setOpen] = useState(false);

  const load = useCallback(() => cachedExerciseSets(db, current!.id, syncEpoch), [db, current, syncEpoch]);
  const { data, error, reload } = useAsyncLoad<ExerciseSetRow[]>({
    enabled: current != null,
    scopeKey: current?.id ?? null,
    db,
    syncEpoch,
    load,
  });

  const rows = useMemo(() => data ?? [], [data]);
  const uses = useMemo(() => exerciseUses(rows), [rows]);
  const earliest = useMemo(() => firstExerciseDate(rows), [rows]);
  const from: ISODate = days === 'all' ? (earliest ?? today) : addDays(today, 1 - days);
  const selected = picked ?? uses[0]?.code ?? null;
  const series = useMemo(() => (selected ? exerciseSeries(rows, selected, from, today) : []), [rows, selected, from, today]);
  const totals = useMemo(() => (selected ? exerciseTotals(rows, selected, from, today) : null), [rows, selected, from, today]);

  if (error) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <LoadFailed title={tr('动作负荷没加载出来')} error={error} onRetry={reload} />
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
  if (uses.length === 0) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <Empty title={tr('还没有记过任何一组')} hint={tr('在训练页把每组的重量和次数记下来，这里就会列出练过的动作和它们的变化。')} />
      </SafeAreaView>
    );
  }

  const name = uses.find((u) => u.code === selected)?.name ?? selected;
  /** The exercise picked, with its own numbers: the picker's row reads them out. */
  const chosen = uses.find((u) => u.code === selected) ?? uses[0];
  // 负重 / 次数 / 组数, plus the height and the distance when the exercise is measured over one (a jump, a bound).
  const measuredHeight = points(series, 'height').length > 0;
  const measuredDistance = points(series, 'distance').length > 0;
  const lineCount = 3 + (measuredHeight ? 1 : 0) + (measuredDistance ? 1 : 0);

  // 选动作: one row for the exercise picked — its icon, its name, its own numbers — that opens the whole list on a tap,
  // so a long history of exercises stays out of the way.
  const picker = (
    <Card style={{ gap: 0 }}>
      <PressScale
        scale={0.99}
        accessibilityLabel={tr('选一个动作（现在 {name}）', { name })}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((v) => !v)}
        style={styles.picker}
      >
        <View style={styles.tile}>
          <Icon name="vbt" size={20} color={colors.rim} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.useName}>{name}</Text>
          {chosen && (
            <Text style={text.caption}>
              {tr('{days} 天 · {sets} 组 · 最近 {date}', { days: chosen.days, sets: chosen.sets, date: shortDate(chosen.lastDate) })}
            </Text>
          )}
        </View>
        {chosen && <Text style={styles.useLoad}>{rowText(chosen)}</Text>}
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={18} color={colors.textMuted} />
      </PressScale>

      {open && (
        <ScrollView style={styles.pickerList} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          <Text style={text.caption}>
            {tr('练过的动作（{n} 个）· 按最近一次练排；数字是记过的全部日子、组数和最重的一组。', { n: uses.length })}
          </Text>
          {uses.map((u) => (
            <PressScale
              key={u.code}
              accessibilityLabel={u.name}
              accessibilityState={{ selected: u.code === selected }}
              onPress={() => {
                setPicked(u.code);
                setOpen(false);
              }}
              style={[styles.useRow, u.code === selected && styles.useRowSelected]}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.useName}>{u.name}</Text>
                <Text style={text.caption}>
                  {tr('{days} 天 · {sets} 组 · 最近 {date}', { days: u.days, sets: u.sets, date: shortDate(u.lastDate) })}
                </Text>
              </View>
              <Text style={styles.useLoad}>{rowText(u)}</Text>
            </PressScale>
          ))}
        </ScrollView>
      )}
    </Card>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={text.muted}>{tr('选一个动作，看它在区间里的负重、次数和组数怎么变；跳高、跳远的动作还会画出高度和距离（cm）。')}</Text>

        {picker}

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
          <Text style={text.section}>{tr('{name} · {lines}', { name, lines: lineCount === 3 ? tr('三个维度') : tr('{n} 个维度', { n: lineCount }) })}</Text>
          <Text style={text.caption}>{tr('{from} – {to}，共 {n} 天练了它。', { from: shortDate(from), to: shortDate(today), n: series.length })}</Text>

          {series.length === 0 ? (
            <Text style={text.muted}>{tr('这段区间里没有练过这个动作，换个大一点的区间。')}</Text>
          ) : (
            <>
              {points(series, 'load').length > 0 ? (
                <>
                  <Text style={styles.dimension}>{tr('负重（当天最重的一组，kg）')}</Text>
                  <TrendChart points={points(series, 'load')} color={colors.accent} height={170} />
                </>
              ) : (
                <Text style={text.caption}>{tr('这个动作一直是自重，没有负重可画。')}</Text>
              )}
              <Text style={styles.dimension}>{tr('次数（当天合计）')}</Text>
              <TrendChart points={points(series, 'reps')} color={colors.rim} height={170} />
              <Text style={styles.dimension}>{tr('组数（当天）')}</Text>
              <TrendChart points={points(series, 'sets')} color={colors.good} height={170} />
              {measuredHeight && (
                <>
                  <Text style={styles.dimension}>{tr('高度（当天最高，cm）')}</Text>
                  <TrendChart points={points(series, 'height')} color={colors.accent} height={170} />
                </>
              )}
              {measuredDistance && (
                <>
                  <Text style={styles.dimension}>{tr('距离（当天最远，cm）')}</Text>
                  <TrendChart points={points(series, 'distance')} color={colors.accent} height={170} />
                </>
              )}
            </>
          )}
        </Card>

        {totals && totals.sessions > 0 && (
          <Card style={{ gap: 6 }}>
            <Text style={text.section}>{tr('区间合计')}</Text>
            <Text style={text.body}>
              {tr('{sessions} 天 · {sets} 组 · {reps} 次', { sessions: totals.sessions, sets: totals.sets, reps: totals.reps })}
            </Text>
            {totals.maxLoadKg != null && (
              <Text style={text.muted}>{tr('最重的一组 {v} kg，总容量 {vol} kg（次数 × 重量）。', { v: decimal(totals.maxLoadKg, 1), vol: totals.volumeKg })}</Text>
            )}
            {totals.maxHeightCm != null && (
              <Text style={text.muted}>{tr('最高的一次 {v} cm。', { v: decimal(totals.maxHeightCm, 1) })}</Text>
            )}
            {totals.maxDistanceCm != null && (
              <Text style={text.muted}>{tr('最远的一次 {v} cm。', { v: decimal(totals.maxDistanceCm, 1) })}</Text>
            )}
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
  picker: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F8E3D8' },
  pickerList: { maxHeight: 340, marginTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  useRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, borderColor: 'transparent' },
  useRowSelected: { borderColor: colors.accent, backgroundColor: colors.accentTile },
  useName: { color: colors.text, fontSize: 15, fontWeight: '600' },
  useLoad: { color: colors.textMuted, fontSize: 12, fontVariant: ['tabular-nums'] },
  dimension: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
});

