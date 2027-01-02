import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, Chip } from '@/components/ui';
import { addCustomMetric } from '@/db/bodyTest';
import { customMetricProblem } from '@/domain/bodyTests';
import { tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import type { BodyTestData } from '@/state/bodyTest';
import { bumpDbVersion, cachedBodyTest } from '@/state/dbCache';
import { useSyncEpoch } from '@/state/sync';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, radius, text } from '@/theme';

/**
 * 加一个体测项目: a metric of the athlete's own — a name, a unit and which way is better (domain/bodyTests.ts). It joins
 * the sheet the tests page lists and the day-by-day form types in, so it can be recorded at once and its numbers get a
 * curve in 历史 like every other body-test metric.
 */
export default function BodyTestNew() {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('');
  const [lower, setLower] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // The metrics already on file: a name is only free when none of them has it.
  const load = useCallback(() => cachedBodyTest(db, current!.id, syncEpoch), [db, current, syncEpoch]);
  const { data } = useAsyncLoad<BodyTestData>({
    enabled: current != null,
    scopeKey: current?.id ?? null,
    db,
    syncEpoch,
    load,
  });

  async function add() {
    if (!current || saving) return;
    const why = customMetricProblem(name, unit, data?.custom ?? []);
    setProblem(why);
    if (why) return;
    setSaving(true);
    try {
      await addCustomMetric(db, current.id, { name, unit, decimals: 1, lowerIsBetter: lower });
      bumpDbVersion(db);
      router.back();
    } catch (e) {
      Alert.alert(tr('保存失败'), String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Card style={{ gap: 10 }}>
          <Text style={text.caption}>
            {tr('体测表里没有的指标自己加：起个名字、写个单位、选越高越好还是越低越好。加完它就在「测试」的体测里，点进去就能记一次、看曲线。')}
          </Text>
          <Field
            label={tr('指标名字')}
            value={name}
            onChangeText={(v) => {
              setName(v);
              setProblem(null);
            }}
            placeholder={tr('比如 深蹲跳峰值功率')}
          />
          <Field label={tr('单位')} value={unit} onChangeText={setUnit} placeholder="W · cm · kg" />
          <View style={styles.chips}>
            <Chip label={tr('越高越好')} selected={!lower} onPress={() => setLower(false)} />
            <Chip label={tr('越低越好')} selected={lower} onPress={() => setLower(true)} color={colors.warn} />
          </View>
          {problem && <Text style={[text.caption, { color: colors.warn }]}>{problem}</Text>}
          <Button label={saving ? tr('保存中') : tr('添加项目')} onPress={() => void add()} busy={saving} disabled={!name.trim()} />
          <Button label={tr('取消')} variant="ghost" onPress={() => router.back()} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

function Field({ label, ...input }: { label: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.textFaint} style={styles.input} {...input} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  field: { gap: 6 },
  fieldLabel: { color: colors.textMuted, fontSize: 12 },
  input: { height: 44, borderRadius: radius.chip, backgroundColor: colors.surfaceRaised, color: colors.text, paddingHorizontal: 12, fontSize: 16 },
  chips: { flexDirection: 'row', gap: 8 },
});
