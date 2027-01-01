import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, LoadFailed, Loading } from '@/components/ui';
import { deleteSessionTemplate, listDaySessions, saveDaySession, type SessionTemplateRow } from '@/db/sessions';
import { shortDate } from '@/domain/dates';
import { formatPrescription, planDay, type Prescription, type SessionTemplate } from '@/domain/plan';
import { asDaySession, groupLabels } from '@/domain/sessionPlan';
import { tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { bumpDbVersion, cachedSessionTemplates } from '@/state/dbCache';
import { useSyncEpoch } from '@/state/sync';
import { loadTraining } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, text } from '@/theme';

/**
 * 加一节课: the day's sessions start from the plan's own session, one of the athlete's templates, or a blank page.
 * Whatever is picked is copied onto the day (day_session), so editing it never touches the template it came from.
 */
export default function SessionTemplates() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (): Promise<{ planSession: SessionTemplate | null; templates: SessionTemplateRow[] }> => {
    const athlete = current!;
    const [data, templates] = await Promise.all([
      loadTraining(db, athlete.id),
      cachedSessionTemplates(db, athlete.id, syncEpoch),
    ]);
    const planned = data ? planDay(data.template, data.plan, date) : null;
    return { planSession: planned?.session ?? null, templates };
  }, [db, current, date, syncEpoch]);

  const { data: loaded, error, reload } = useAsyncLoad<{ planSession: SessionTemplate | null; templates: SessionTemplateRow[] }>({
    enabled: current != null,
    scopeKey: current ? `${current.id}:${date}` : null,
    db,
    load,
  });

  if (error) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <LoadFailed title={tr('模版没加载出来')} error={error} onRetry={reload} />
      </SafeAreaView>
    );
  }
  if (!loaded) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <Loading />
      </SafeAreaView>
    );
  }

  async function add(t: { name: string; focus?: string; items: Prescription[] }) {
    if (busy) return;
    setBusy(true);
    try {
      const rows = await listDaySessions(db, current!.id, date);
      const planSession = loaded!.planSession;
      // 加一节课 on a day still following the plan keeps the plan's session: it is copied onto the day first, so the
      // new session is added next to it rather than replacing it.
      if (rows.length === 0 && planSession && planSession !== t) {
        await saveDaySession(db, current!.id, date, asDaySession(planSession));
      }
      await saveDaySession(db, current!.id, date, asDaySession(t));
      bumpDbVersion(db);
      router.back();
    } catch (e) {
      Alert.alert(tr('没能加进这天的训练'), String(e));
    } finally {
      setBusy(false);
    }
  }

  function remove(t: SessionTemplateRow) {
    Alert.alert(tr('删掉这个模版？'), tr('「{name}」从「我的模版」去掉，已经排进日子的课不受影响。', { name: t.name }), [
      { text: tr('取消'), style: 'cancel' },
      {
        text: tr('删除'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteSessionTemplate(db, current!.id, t.id);
              bumpDbVersion(db);
              reload();
            } catch (e) {
              Alert.alert(tr('没能删除'), String(e));
            }
          })();
        },
      },
    ]);
  }



  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={text.muted}>{tr('{date} · 一天可以有好几节课：早上力量、下午田径各排一节。', { date: shortDate(date) })}</Text>

        <Button label={tr('自己写一节课')} onPress={() => router.push({ pathname: '/session/edit', params: { date, fresh: '1' } })} />
        <Text style={text.caption}>
          {tr('点一下就复制到这天；这天原本按计划的课会先留在前面，再加你要的这一节。')}
        </Text>

        {loaded.planSession && (
          <Card style={{ gap: 8 }}>
            <Text style={text.section}>{tr('按计划的这节课')}</Text>
            <TemplateRow session={loaded.planSession} disabled={busy} onPress={() => void add(loaded.planSession!)} />
          </Card>
        )}

        <Card style={{ gap: 8 }}>
          <Text style={text.section}>{tr('我的模版')}</Text>
          {loaded.templates.length === 0 && (
            <Text style={text.muted}>{tr('还没有自己的模版。在训练页点一节课的「存为模版」，它就会出现在这里，也写进备份文件里。')}</Text>
          )}
          {loaded.templates.map((t) => (
            <View key={t.id} style={styles.templateRow}>
              <View style={{ flex: 1 }}>
                <TemplateRow session={t} disabled={busy} onPress={() => void add(t)} />
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={tr('删掉模版{name}', { name: t.name })} onPress={() => remove(t)} hitSlop={8}>
                <Text style={styles.remove}>{tr('删除')}</Text>
              </Pressable>
            </View>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

/** One template to pick: its name, what it trains and its exercises with their block numbers. */
function TemplateRow({ session, disabled, onPress }: { session: { name: string; focus: string; items: Prescription[] }; disabled: boolean; onPress: () => void }) {
  const labels = groupLabels(session.items);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr('用模版{name}', { name: session.name })} disabled={disabled} onPress={onPress} style={{ gap: 4 }}>
      <Text style={text.heading}>{session.name}</Text>
      {session.focus ? <Text style={text.caption}>{session.focus}</Text> : null}
      {session.items.map((p) => (
        <Text key={p.code} style={text.muted}>
          {labels.has(p.code) ? `${labels.get(p.code)} · ` : ''}
          {`${p.name}  ${formatPrescription(p)}`}
        </Text>
      ))}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, gap: 16 },
  templateRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  remove: { color: colors.warn, fontSize: 14, paddingVertical: 2 },
});
