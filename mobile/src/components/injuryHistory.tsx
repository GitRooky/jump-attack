import { router, Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { InjuryList } from '@/components/InjuryList';
import { TrendChart } from '@/components/TrendChart';
import { Button, Card, Empty, LoadFailed, Loading } from '@/components/ui';
import { shortDate } from '@/domain/dates';
import { injurySeries, PAIN_LIMIT, siteName, type InjuryEntry, type InjurySite } from '@/domain/injury';
import { tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { cachedInjuries } from '@/state/dbCache';
import { useSyncEpoch } from '@/state/sync';
import { todayISO } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, fonts, text } from '@/theme';

/**
 * 伤病走势: one body site's records — the pain 0–10 drawn over the days against the line that cuts the jumps
 * (domain/injury.ts PAIN_LIMIT), and every record listed under it with how much it changed training and how it came
 * on. The numbers are the ones the injury log wrote, so logging one on the training tab feeds this curve.
 */
export function InjurySiteHistory({ site }: { site: InjurySite }) {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const today = todayISO();
  const load = useCallback(() => cachedInjuries(db, current!.id, syncEpoch), [db, current, syncEpoch]);
  const { data, error, reload } = useAsyncLoad<InjuryEntry[]>({
    enabled: current != null,
    scopeKey: current?.id ?? null,
    cacheKey: current ? `injurySite:${current.id}:${site}` : null,
    db,
    syncEpoch,
    load,
  });

  const series = useMemo(() => (data ? (injurySeries(data).find((s) => s.site === site) ?? null) : null), [data, site]);
  /** Every record of this site: the list under the curve edits and deletes them in place. */
  const siteEntries = useMemo(() => (data ?? []).filter((e) => e.site === site), [data, site]);

  if (error) return <LoadFailed title={tr('伤病记录没加载出来')} error={error} onRetry={reload} />;
  if (!data) return <Loading />;

  const name = siteName(site);
  const points = (series?.points ?? []).map((p) => ({
    label: shortDate(p.date).split(' ')[0],
    value: p.pain,
    display: String(p.pain),
  }));
  const sinceFirst = series && series.count > 1 ? series.lastPain - series.points[0].pain : null;

  return (
    <>
      <Stack.Screen options={{ title: name }} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {!series ? (
          <Empty title={tr('这个部位还没有记录')} hint={tr('在「伤病记录」里记一条，这里就会出现它的走势。')} />
        ) : (
          <>
            <View style={styles.header}>
              <Text style={styles.count}>{tr('{length} 次记录', { length: series.count })}</Text>
              <View style={styles.headline}>
                <Text style={[styles.big, series.lastPain > PAIN_LIMIT && { color: colors.warn }]}>{series.lastPain}</Text>
                <Text style={styles.outOf}>/10</Text>
                {sinceFirst != null && sinceFirst !== 0 && (
                  <Text style={[styles.change, { color: sinceFirst < 0 ? colors.good : colors.warn }]}>
                    {tr('首次以来 {p}{delta} {unit}', { p: sinceFirst > 0 ? '+' : '−', delta: Math.abs(sinceFirst), unit: tr('分') })}
                  </Text>
                )}
              </View>
              <Text style={text.caption}>
                {tr('{from} – {to} · 最高 {max} 分 · 最近 {date}', {
                  from: shortDate(series.firstDate),
                  to: shortDate(series.lastDate),
                  max: series.maxPain,
                  date: shortDate(series.lastDate),
                })}
              </Text>
              <TrendChart
                points={points}
                color={colors.warn}
                height={200}
                target={{ value: PAIN_LIMIT, label: tr('减跳线 {n} 分', { n: PAIN_LIMIT }) }}
              />
            </View>

            <Card style={{ gap: 6 }}>
              <Text style={text.section}>{tr('每一次记录')}</Text>
              {/* 每一条都能改、能删；加的默认就是这个部位（今天、训练中）。写的还是 injury 表。 */}
              <InjuryList entries={siteEntries} today={today} all addSite={site} showSite={false} onChange={reload} />
            </Card>
          </>
        )}
        <Button label={tr('去「伤病记录」记一条')} variant="secondary" onPress={() => router.push('/injury')} />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingTop: 4, gap: 12 },
  header: { gap: 6 },
  count: { color: colors.textMuted, fontSize: 13 },
  headline: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  big: { color: colors.warn, fontFamily: fonts.numericBold, fontSize: 40, lineHeight: 44, fontVariant: ['tabular-nums'] },
  outOf: { color: colors.textMuted, fontSize: 15 },
  change: { marginLeft: 'auto', fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.divider },
  dateCell: { color: colors.text, fontSize: 14, fontVariant: ['tabular-nums'] },
  painCell: { color: colors.text, fontFamily: fonts.numeric, fontSize: 16, fontVariant: ['tabular-nums'] },
});
