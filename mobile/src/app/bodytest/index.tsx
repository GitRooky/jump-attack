import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { PressScale } from '@/components/motion';
import { Button, Card, Chip, LoadFailed, Loading } from '@/components/ui';
import { addCustomMetric, deleteCustomMetric, saveBodyTestDay } from '@/db/bodyTest';
import {
  BODY_TEST_GROUPS,
  bodyTestDays,
  bodyTestMetrics,
  customMetricProblem,
  formatBodyTest,
  parseBodyTest,
  type BodyTestMetric,
  type CustomMetric,
} from '@/domain/bodyTests';
import { addDays, shortDate, type ISODate } from '@/domain/dates';
import { tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import type { BodyTestData } from '@/state/bodyTest';
import { athleteProfileKey, bumpDbVersion, cachedBodyTest } from '@/state/dbCache';
import { useSyncEpoch } from '@/state/sync';
import { todayISO } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, fonts, radius, text } from '@/theme';

/**
 * 体测数据记录: the numbers a test day hands over — 1RM lifts, the force plate's jumps and IMTP forces, the Keiser peak
 * powers — typed in by hand, one day at a time (domain/bodyTests.ts has the list). An athlete can add metrics of
 * their own, and 「画曲线」 draws whichever of them are picked over a stretch of days.
 */
export default function BodyTestScreen() {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const today = todayISO();
  const [date, setDate] = useState<ISODate>(today);
  const [draftOf, setDraftOf] = useState<{ key: string; values: Record<string, string> }>({ key: '', values: {} });
  const [saving, setSaving] = useState(false);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const [problemAt, setProblem] = useState<{ key: string; text: string } | null>(null);
  const [newName, setNewName] = useState('');
  const [newUnit, setNewUnit] = useState('');
  const [lowerIsBetter, setLowerIsBetter] = useState(false);
  const [metricProblem, setMetricProblem] = useState<string | null>(null);

  const load = useCallback(() => cachedBodyTest(db, current!.id, syncEpoch), [db, current, syncEpoch]);
  const { data, error, reload, setData } = useAsyncLoad<BodyTestData>({
    enabled: current != null,
    scopeKey: current?.id ?? null,
    cacheKey: current ? `bodytest:${athleteProfileKey(current)}` : null,
    db,
    syncEpoch,
    load,
  });

  const metrics = useMemo(() => (data ? bodyTestMetrics(data.custom) : []), [data]);
  const dayValues = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of data?.rows ?? []) if (r.date === date) m.set(r.metric, r.value);
    return m;
  }, [data, date]);

  // What was typed is kept under the day it was typed for: another day (or athlete) starts from what is on file.
  const dayKey = `${current?.id ?? 0}:${date}`;
  const draft = draftOf.key === dayKey ? draftOf.values : {};
  const problem = problemAt?.key === dayKey ? problemAt.text : null;
  const saved = savedKey === dayKey;
  const valueOf = (code: string) => draft[code] ?? (dayValues.has(code) ? String(dayValues.get(code)) : '');
  const edit = (code: string, v: string) => {
    setDraftOf({ key: dayKey, values: { ...draft, [code]: v } });
    setSavedKey(null);
    setProblem(null);
  };

  async function refresh(athleteId: number) {
    bumpDbVersion(db);
    setData(await cachedBodyTest(db, athleteId, syncEpoch));
  }

  async function save() {
    if (!current || !data) return;
    const values: Record<string, number | null> = {};
    for (const [code, raw] of Object.entries(draft)) {
      const metric = metrics.find((m) => m.code === code);
      if (!metric) continue;
      const read = parseBodyTest(raw, metric);
      if (!read.ok) {
        setProblem({ key: dayKey, text: read.problem });
        return;
      }
      values[code] = read.value;
    }
    if (Object.keys(values).length === 0) return;
    setSaving(true);
    setProblem(null);
    try {
      await saveBodyTestDay(db, current.id, date, values);
      await refresh(current.id);
      setDraftOf({ key: dayKey, values: {} });
      setSavedKey(dayKey);
    } catch (e) {
      Alert.alert(tr('保存失败'), String(e));
    } finally {
      setSaving(false);
    }
  }

  async function addMetric() {
    if (!current || !data) return;
    const why = customMetricProblem(newName, newUnit, data.custom);
    setMetricProblem(why);
    if (why) return;
    try {
      await addCustomMetric(db, current.id, { name: newName, unit: newUnit, decimals: 1, lowerIsBetter });
      await refresh(current.id);
      setNewName('');
      setNewUnit('');
      setLowerIsBetter(false);
    } catch (e) {
      Alert.alert(tr('保存失败'), String(e));
    }
  }

  function removeMetric(m: CustomMetric) {
    if (!current) return;
    Alert.alert(tr('删掉「{name}」？', { name: m.name }), tr('这个指标记过的数字也一起删掉。'), [
      { text: tr('取消'), style: 'cancel' },
      {
        text: tr('删掉'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteCustomMetric(db, current.id, m.id);
              await refresh(current.id);
              setDraftOf({ key: dayKey, values: Object.fromEntries(Object.entries(draft).filter(([code]) => code !== `custom:${m.id}`)) });
            } catch (e) {
              Alert.alert(tr('保存失败'), String(e));
            }
          })();
        },
      },
    ]);
  }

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
  const days = bodyTestDays(data.rows, metrics);
  const changed = Object.keys(draft).length > 0;

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Text style={text.muted}>{tr('按天手录 1RM、测力台、Keiser 的数字；想看的指标点「画曲线」一起画出来。')}</Text>

        <Card style={{ gap: 10 }}>
          <View style={styles.dayRow}>
            <PressScale accessibilityLabel={tr('前一天')} hitSlop={8} onPress={() => setDate(addDays(date, -1))} style={styles.dayArrow}>
              <Icon name="chevronLeft" size={20} color={colors.accent} />
            </PressScale>
            <View style={{ flex: 1, alignItems: 'center', gap: 2 }}>
              <Text style={text.heading}>{shortDate(date)}</Text>
              <Text style={text.caption}>{date === today ? tr('今天') : date}</Text>
            </View>
            <PressScale accessibilityLabel={tr('后一天')} hitSlop={8} onPress={() => setDate(addDays(date, 1))} style={styles.dayArrow}>
              <Icon name="chevronRight" size={20} color={colors.accent} />
            </PressScale>
          </View>
          {date !== today && <Button label={tr('回到今天')} variant="secondary" onPress={() => setDate(today)} />}
        </Card>

        {groups.map((g) => (
          <Card key={g.key} style={{ gap: 10 }}>
            <Text style={text.section}>{g.name}</Text>
            {g.items.map((m) => (
              <MetricField key={m.code} metric={m} value={valueOf(m.code)} onChangeText={(v) => edit(m.code, v)} />
            ))}
          </Card>
        ))}

        {problem && <Text style={[text.muted, { color: colors.warn }]}>{problem}</Text>}
        <Button label={saved ? tr('已保存') : tr('保存今天的数字')} onPress={save} busy={saving} disabled={!changed} />
        <Button label={tr('画曲线')} variant="secondary" onPress={() => router.push('/bodytest/curves')} />

        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('自定义指标')}</Text>
          {data.custom.length === 0 && <Text style={text.muted}>{tr('上面没有的指标可以自己加：起个名字、写个单位、选越高越好还是越低越好。')}</Text>}
          {data.custom.map((m) => (
            <View key={m.id} style={styles.customRow}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={text.body}>{m.name}</Text>
                <Text style={text.caption}>
                  {m.unit ? tr('单位 {unit} · ', { unit: m.unit }) : ''}
                  {m.lowerIsBetter ? tr('越低越好') : tr('越高越好')}
                </Text>
              </View>
              <PressScale accessibilityLabel={tr('删掉 {name}', { name: m.name })} hitSlop={8} onPress={() => removeMetric(m)} style={styles.trash}>
                <Icon name="trash" size={18} color={colors.textMuted} />
              </PressScale>
            </View>
          ))}
          <Field label={tr('指标名字')} value={newName} onChangeText={setNewName} placeholder={tr('比如 深蹲跳峰值功率')} />
          <Field label={tr('单位')} value={newUnit} onChangeText={setNewUnit} placeholder="W · cm · kg" />
          <View style={styles.chips}>
            <Chip label={tr('越高越好')} selected={!lowerIsBetter} onPress={() => setLowerIsBetter(false)} />
            <Chip label={tr('越低越好')} selected={lowerIsBetter} onPress={() => setLowerIsBetter(true)} color={colors.warn} />
          </View>
          {metricProblem && <Text style={[text.muted, { color: colors.warn }]}>{metricProblem}</Text>}
          <Button label={tr('添加指标')} variant="secondary" onPress={addMetric} disabled={!newName.trim()} />
        </Card>

        {days.length > 0 && (
          <Card style={{ gap: 8 }}>
            <Text style={text.section}>{tr('最近的记录')}</Text>
            {days.slice(0, 8).map((d) => (
              <PressScale key={d.date} accessibilityLabel={tr('看 {date} 的记录', { date: d.date })} onPress={() => setDate(d.date)} style={styles.dayLink}>
                <Text style={text.body}>{shortDate(d.date)}</Text>
                <Text style={text.caption} numberOfLines={2}>
                  {d.entries.map((e) => `${e.metric.name} ${formatBodyTest(e.metric, e.value)}`).join(' · ')}
                </Text>
              </PressScale>
            ))}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}


/** One metric's number for the day: the name over the input, the unit beside it. */
function MetricField({ metric, value, onChangeText }: { metric: BodyTestMetric; value: string; onChangeText: (v: string) => void }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{metric.name}</Text>
      <View style={styles.inputRow}>
        <TextInput
          accessibilityLabel={metric.name}
          value={value}
          onChangeText={onChangeText}
          keyboardType="decimal-pad"
          placeholder="—"
          placeholderTextColor={colors.textFaint}
          style={styles.input}
        />
        {metric.unit ? <Text style={styles.unit}>{metric.unit}</Text> : null}
      </View>
    </View>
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
  dayRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dayArrow: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  field: { gap: 6 },
  fieldLabel: { color: colors.textMuted, fontSize: 12 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, height: 44, borderRadius: radius.chip, backgroundColor: colors.surfaceRaised, color: colors.text, paddingHorizontal: 12, fontSize: 16, fontFamily: fonts.numeric },
  unit: { color: colors.textMuted, fontSize: 12, width: 44 },
  chips: { flexDirection: 'row', gap: 8 },
  customRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  trash: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  dayLink: { gap: 2, paddingVertical: 6 },
});

