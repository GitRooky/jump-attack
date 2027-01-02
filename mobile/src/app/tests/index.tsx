import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { CategoryRow, ExtraRow } from '@/components/moduleRows';
import { PressScale } from '@/components/motion';
import { bodyTestLatest, bodyTestMetrics } from '@/domain/bodyTests';
import { shortDate } from '@/domain/dates';
import { CATEGORIES, SUPPORT_CATEGORIES } from '@/domain/metrics';
import { decimal, tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import type { BodyTestData } from '@/state/bodyTest';
import { cachedBodyTest } from '@/state/dbCache';
import { useSyncEpoch } from '@/state/sync';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, fonts, radius, text } from '@/theme';

const TEST_CATEGORIES = CATEGORIES.filter((c) => !SUPPORT_CATEGORIES.includes(c.key));
const SUPPORT = CATEGORIES.filter((c) => SUPPORT_CATEGORIES.includes(c.key));

/**
 * 测试: every test module in one place — the jump, speed, VBT and recovery screens, then the body-test sheet's own
 * items (domain/bodyTests.ts: the presets and the athlete's own), each a row that opens its curve, where one more
 * reading is typed in. A metric the sheet does not have yet can be added from here. 灵活度 and 体能耐力 sit at the
 * bottom, as they do on the home screen; the training side stays off this page.
 */
export default function TestsScreen() {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const load = useCallback(() => cachedBodyTest(db, current!.id, syncEpoch), [db, current, syncEpoch]);
  const { data } = useAsyncLoad<BodyTestData>({
    enabled: current != null,
    scopeKey: current?.id ?? null,
    db,
    syncEpoch,
    load,
  });

  // Every metric of the sheet — the presets and the athlete's own — with its newest reading when it has one.
  const metrics = useMemo(() => (data ? bodyTestMetrics(data.custom) : []), [data]);
  const latest = useMemo(() => new Map((data ? bodyTestLatest(data.rows, metrics) : []).map((l) => [l.metric.code, l])), [data, metrics]);

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={text.muted}>
          {tr('测试都在这里：跳跃、速度、VBT、恢复，还有体测表的每一个项目——点一条就能记一次，曲线也画在里面。')}
        </Text>
        <View style={styles.list}>
          {TEST_CATEGORIES.map((c) => (
            <CategoryRow key={c.key} category={c} />
          ))}
        </View>

        <Text style={text.section}>{tr('体测')}</Text>
        <View style={styles.list}>
          {metrics.map((m) => {
            const hit = latest.get(m.code);
            return (
              <PressScale
                key={m.code}
                scale={0.98}
                accessibilityLabel={m.name}
                onPress={() => router.push({ pathname: '/history/[metric]', params: { metric: m.code } })}
                style={styles.row}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.rowName}>{m.name}</Text>
                  <Text style={styles.rowSub}>
                    {hit
                      ? tr('{length} 次记录 · 最近 {date}', { length: hit.count, date: shortDate(hit.date) })
                      : tr('还没有记录，点进去记一次')}
                  </Text>
                </View>
                {hit ? (
                  <Text style={styles.rowValue}>
                    {decimal(hit.last, m.decimals)} <Text style={styles.rowUnit}>{m.unit}</Text>
                  </Text>
                ) : null}
                <Icon name="chevronRight" size={18} color={colors.textMuted} />
              </PressScale>
            );
          })}
          <PressScale scale={0.98} accessibilityLabel={tr('加一个体测项目')} onPress={() => router.push('/bodytest/new')} style={styles.row}>
            <View style={styles.tile}>
              <Icon name="plus" size={20} color={colors.accent} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.rowName}>{tr('加一个项目')}</Text>
              <Text style={styles.rowSub}>{tr('体测表里没有的，自己起个名字、写个单位、选越高越好还是越低越好。')}</Text>
            </View>
            <Icon name="chevronRight" size={18} color={colors.textMuted} />
          </PressScale>
          <ExtraRow
            href="/bodytest"
            title={tr('体测数据记录')}
            subtitle={tr('按天把一整张表一起录；自己加的项目也在那里改和删')}
            icon="edit"
            color={colors.accent}
            tile={colors.accentTile}
          />
        </View>

        <Text style={text.section}>{tr('辅助')}</Text>
        <View style={styles.list}>
          {SUPPORT.map((c) => (
            <CategoryRow key={c.key} category={c} />
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  list: { gap: 10 },
  row: { backgroundColor: colors.surface, borderRadius: radius.row, minHeight: 64, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 12 },
  tile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentTile },
  rowName: { color: colors.text, fontSize: 15, fontWeight: '600' },
  rowSub: { color: colors.textMuted, fontSize: 12 },
  rowValue: { color: colors.accent, fontFamily: fonts.numeric, fontSize: 20, fontVariant: ['tabular-nums'] },
  rowUnit: { color: colors.textMuted, fontSize: 13 },
});
