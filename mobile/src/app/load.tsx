import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { TrendChart } from '@/components/TrendChart';
import { Button, Card, Chip, LoadFailed, Loading } from '@/components/ui';
import { addDays, shortDate } from '@/domain/dates';
import { ACWR_HIGH, MIN_LOAD_DAYS } from '@/domain/load';
import { decimal, tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { loadCurves, type LoadCurves } from '@/state/load';
import { todayISO } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, text } from '@/theme';

const RANGES = [7, 28, 90];
const dayLabel = (date: string) => shortDate(date).split(' ')[0];

/**
 * 生成负荷曲线: the session load (sRPE × minutes), its 7- and 28-day exponentially weighted averages and their ratio,
 * with last night's sleep hours and sleep score, over a stretch of days the athlete picks. The method is trackload's
 * (domain/load.ts); the ratio is read as "this week against what you are used to", never as an injury risk
 * (Impellizzeri 2020).
 */
export default function LoadCurvesScreen() {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const today = todayISO();
  const [days, setDays] = useState(28);
  const from = addDays(today, 1 - days);

  const load = useCallback(() => loadCurves(db, current!.id, from, today), [db, current, from, today]);
  const { data, error, reload } = useAsyncLoad<LoadCurves>({
    enabled: current != null,
    scopeKey: current ? `${current.id}:${days}:${today}` : null,
    db,
    load,
  });

  if (error) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <LoadFailed title={tr('负荷曲线没加载出来')} error={error} onRetry={reload} />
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

  const loadPoints = data.load.map((p) => ({ label: dayLabel(p.date), value: p.load, display: String(Math.round(p.load)) }));
  const acutePoints = data.load.map((p) => ({ label: '', value: p.acute, display: String(Math.round(p.acute)) }));
  const chronicPoints = data.load.map((p) => ({ label: '', value: p.chronic, display: String(Math.round(p.chronic)) }));
  const acwr = data.load.filter((p) => p.acwr != null).map((p) => ({ label: dayLabel(p.date), value: p.acwr!, display: decimal(p.acwr!, 2) }));
  const sleepPoints = data.sleep.filter((d) => d.sleep != null).map((d) => ({ label: dayLabel(d.date), value: d.sleep!, display: decimal(d.sleep!, 1) }));
  const scorePoints = data.sleep.filter((d) => d.sleepScore != null).map((d) => ({ label: dayLabel(d.date), value: d.sleepScore!, display: String(Math.round(d.sleepScore!)) }));

  const totalLoad = data.load.reduce((sum, p) => sum + p.load, 0);
  const peakAcwr = acwr.length ? Math.max(...acwr.map((p) => p.value)) : null;
  const mean = (xs: { value: number }[]) => (xs.length ? xs.reduce((s, p) => s + p.value, 0) / xs.length : null);
  const meanSleep = mean(sleepPoints);
  const meanScore = mean(scorePoints);

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('区间')}</Text>
          <View style={styles.chips}>
            {RANGES.map((n) => (
              <Chip key={n} label={tr('最近 {n} 天', { n })} selected={days === n} onPress={() => setDays(n)} color={colors.accent} />
            ))}
          </View>
          <Text style={text.caption}>
            {tr('{from} – {to}：负荷 = 整节课 RPE × 时长；急性 7 天、慢性 28 天 EWMA。', { from: shortDate(from), to: shortDate(today) })}
          </Text>
          <Button label={tr('登记每日负荷')} variant="secondary" onPress={() => router.push('/dailyload')} />
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={text.section}>{tr('负荷')}</Text>
          {loadPoints.length ? (
            <>
              <TrendChart points={loadPoints} color={colors.accent} height={180} />
              <Text style={text.caption}>{tr('每天的训练负荷（sRPE × 分钟），区间合计 {total}。', { total: Math.round(totalLoad) })}</Text>
            </>
          ) : (
            <Text style={text.muted}>{tr('这段区间没有带 RPE 和时长的训练课。')}</Text>
          )}
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={text.section}>{tr('急性 / 慢性')}</Text>
          {acutePoints.length ? (
            <>
              <TrendChart points={chronicPoints} color={colors.border} height={140} showLabels={false} />
              <TrendChart points={acutePoints} color={colors.accent} height={140} showLabels={false} />
              <Text style={text.caption}>{tr('浅色是 28 天慢性负荷，深色是 7 天急性负荷。')}</Text>
            </>
          ) : (
            <Text style={text.muted}>{tr('这段区间还没有负荷记录。')}</Text>
          )}
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={text.section}>{tr('负荷比（ACWR）')}</Text>
          {acwr.length ? (
            <>
              <TrendChart points={acwr} color={colors.accent} height={180} target={{ value: ACWR_HIGH, label: tr('{v} 以上算高', { v: ACWR_HIGH }) }} />
              <Text style={text.caption}>
                {tr('这周负荷相对你习惯的水平：{high}。它只说明比习惯的高还是低，不是受伤风险。', {
                  high: peakAcwr != null && peakAcwr > ACWR_HIGH ? tr('区间最高 {v}，偏高', { v: decimal(peakAcwr, 2) }) : tr('区间最高 {v}', { v: peakAcwr != null ? decimal(peakAcwr, 2) : '—' }),
                })}
              </Text>
            </>
          ) : (
            <Text style={text.muted}>{tr('记满 {MIN_LOAD_DAYS} 天的训练负荷后才有负荷比。', { MIN_LOAD_DAYS })}</Text>
          )}
        </Card>

        <Card style={{ gap: 8 }}>
          <Text style={text.section}>{tr('睡眠')}</Text>
          {sleepPoints.length ? (
            <>
              <TrendChart points={sleepPoints} color={colors.good} height={180} />
              <Text style={text.caption}>{tr('睡眠时长（小时），区间平均 {v} 小时。', { v: meanSleep != null ? decimal(meanSleep, 1) : '—' })}</Text>
            </>
          ) : (
            <Text style={text.muted}>{tr('这段区间没有睡眠记录。')}</Text>
          )}
          {scorePoints.length > 0 && (
            <>
              <TrendChart points={scorePoints} color={colors.warn} height={180} />
              <Text style={text.caption}>{tr('睡眠分数（无量纲），区间平均 {v}。', { v: meanScore != null ? decimal(meanScore, 1) : '—' })}</Text>
            </>
          )}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

