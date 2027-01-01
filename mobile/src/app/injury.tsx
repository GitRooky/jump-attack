import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScoreScale } from '@/components/ScoreScale';
import { Button, Card, Chip, LoadFailed, Loading } from '@/components/ui';
import { saveInjury } from '@/db/injury';
import { shortDate } from '@/domain/dates';
import {
  IMPACT_NAMES,
  INJURY_SITES,
  injuryStatus,
  ONSET_NAMES,
  PAIN_HINT,
  PAIN_LIMIT,
  painProblem,
  recentInjuries,
  siteName,
  type InjuryEntry,
  type InjuryImpact,
  type InjuryOnset,
  type InjurySite,
} from '@/domain/injury';
import { tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { bumpDbVersion, cachedInjuries } from '@/state/dbCache';
import { useSyncEpoch } from '@/state/sync';
import { todayISO } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, text } from '@/theme';

const EMPTY: InjuryEntry[] = [];
const IMPACTS: InjuryImpact[] = [0, 1, 2, 3];
const ONSETS: InjuryOnset[] = ['acute', 'overuse'];
const COLOR = colors.warn;

/**
 * The injury log, in the OSTRC overuse-questionnaire shape: which body site, the pain now (0–10), how much it changes
 * training and whether one movement caused it. A record logged today is read from tomorrow's training on
 * (domain/injury.ts).
 */
export default function InjuryScreen() {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const today = todayISO();
  const [site, setSite] = useState<InjurySite>('knee');
  const [pain, setPain] = useState<number | null>(null);
  const [impact, setImpact] = useState<InjuryImpact>(0);
  const [onset, setOnset] = useState<InjuryOnset>('overuse');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(() => cachedInjuries(db, current!.id, syncEpoch), [db, current, syncEpoch]);
  const { data: entries, error, reload } = useAsyncLoad<InjuryEntry[]>({
    enabled: current != null,
    scopeKey: current?.id ?? null,
    cacheKey: current ? `injuries:${current.id}` : null,
    db,
    syncEpoch,
    load,
  });

  if (error) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <LoadFailed title={tr('伤病记录没加载出来')} error={error} onRetry={reload} />
      </SafeAreaView>
    );
  }
  if (entries == null) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <Loading />
      </SafeAreaView>
    );
  }

  const list = entries ?? EMPTY;
  const recent = recentInjuries(list, today);
  const status = injuryStatus(list, today);
  const problem = pain == null ? null : painProblem(pain);
  const ready = pain != null && problem == null;

  async function write() {
    if (!current || pain == null) return;
    setSaving(true);
    try {
      await saveInjury(db, current.id, { date: today, kind: 'session', site, pain, impact, onset });
      bumpDbVersion(db);
      reload();
      setSaved(true);
    } catch (e) {
      Alert.alert(tr('保存失败'), String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Card style={{ gap: 6 }}>
          <Text style={text.section}>{tr('这次课的伤病情况')}</Text>
          {status?.reasons.length ? (
            status.reasons.map((r) => (
              <Text key={r} style={[text.muted, (status.light === 'red' || status.light === 'stop') && { color: colors.warn }]}>
                {r}
              </Text>
            ))
          ) : (
            <Text style={text.muted}>{tr('最近一周没有红灯。新记的一条从明天的训练开始算。')}</Text>
          )}
          {recent.map((e) => (
            <Text key={`${e.date}-${e.site}-${e.kind}`} style={styles.row}>
              {shortDate(e.date)} · {siteName(e.site)} · {tr('{pain} 分', { pain: e.pain })} · {IMPACT_NAMES[e.impact]} · {ONSET_NAMES[e.onset]}
            </Text>
          ))}
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('记一条（今天）')}</Text>
          <Text style={text.caption}>{tr('按 OSTRC 过度使用伤问卷记：部位、疼痛 0–10、对训练的影响、发生方式。')}</Text>
          <Text style={styles.label}>{tr('部位')}</Text>
          <View style={styles.chips}>
            {INJURY_SITES.map((s) => (
              <Chip key={s.code} label={s.name} selected={site === s.code} onPress={() => setSite(s.code)} color={COLOR} />
            ))}
          </View>
          <ScoreScale label={tr('现在最疼几分')} value={pain} onPick={setPain} hint={tr(PAIN_HINT)} warnAbove={PAIN_LIMIT} />
          <Text style={styles.label}>{tr('对训练的影响')}</Text>
          <View style={styles.chips}>
            {IMPACTS.map((i) => (
              <Chip key={i} label={IMPACT_NAMES[i]} selected={impact === i} onPress={() => setImpact(i)} color={COLOR} />
            ))}
          </View>
          <Text style={styles.label}>{tr('怎么来的')}</Text>
          <View style={styles.chips}>
            {ONSETS.map((o) => (
              <Chip key={o} label={ONSET_NAMES[o]} selected={onset === o} onPress={() => setOnset(o)} color={COLOR} />
            ))}
          </View>
          {problem && <Text style={styles.problem}>{problem}</Text>}
          <Button label={saved ? tr('已保存') : tr('保存')} onPress={write} busy={saving} disabled={!ready} />
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  label: { color: colors.text, fontSize: 14, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { color: colors.textSoft, fontSize: 13, fontVariant: ['tabular-nums'] },
  problem: { color: colors.warn, fontSize: 13 },
});
