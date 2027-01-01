import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CategoryRow, ExtraRow } from '@/components/moduleRows';
import { CATEGORIES, SUPPORT_CATEGORIES } from '@/domain/metrics';
import { tr } from '@/i18n';
import { colors, text } from '@/theme';

const TEST_CATEGORIES = CATEGORIES.filter((c) => !SUPPORT_CATEGORIES.includes(c.key));
const SUPPORT = CATEGORIES.filter((c) => SUPPORT_CATEGORIES.includes(c.key));

/**
 * 测试: every test module in one place — the jump, speed, VBT and recovery screens, the body-test log typed in day by
 * day and the curve of one of its metrics — kept apart from the training side (the training tab, 动作负荷 on the home
 * screen). 灵活度 and 体能耐力 sit at the bottom, as they do on the home screen.
 */
export default function TestsScreen() {
  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={text.muted}>{tr('测试都在这里：跳跃、速度、VBT、恢复，还有按天手录的体测数字和单个指标的曲线。')}</Text>
        <View style={styles.list}>
          {TEST_CATEGORIES.map((c) => (
            <CategoryRow key={c.key} category={c} />
          ))}
          <ExtraRow
            href="/bodytest"
            title={tr('体测数据记录')}
            subtitle={tr('1RM · 测力台 · Keiser，按天手录')}
            icon="edit"
            color={colors.accent}
            tile={colors.accentTile}
          />
          <ExtraRow
            href="/bodytest/curves"
            title={tr('体测指标曲线')}
            subtitle={tr('选一个指标和一个区间，画它的变化')}
            icon="trend"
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
});
