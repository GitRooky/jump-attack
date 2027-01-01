import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ScoreScale } from '@/components/ScoreScale';
import { Button, Card, LoadFailed, Loading } from '@/components/ui';
import { dailyLoadOf, listSessionLoads, saveDailyLoad } from '@/db/load';
import { addDays, shortDate, type ISODate } from '@/domain/dates';
import { parseNumber } from '@/domain/entry';
import { sessionLoad } from '@/domain/load';
import { tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { bumpDbVersion } from '@/state/dbCache';
import { todayISO } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, text } from '@/theme';

const RECENT_DAYS = 14;

type DayLoad = Awaited<ReturnType<typeof dailyLoadOf>>;
type Logged = { date: ISODate; rpe: number; minutes: number };

/**
 * 登记每日负荷: one day's session RPE and minutes, which multiplied are the day's training load (domain/load.ts). A day
 * with a workout keeps them on the workout (so its own finish card agrees); any other day, a match day or a session
 * logged on paper, is kept in daily_load. The last two weeks are listed to edit.
 */
export default function DailyLoadScreen() {
  const { date: dateParam } = useLocalSearchParams<{ date?: string }>();
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const today = todayISO();
  const [date, setDate] = useState<ISODate>(() => (dateParam && dateParam <= today ? dateParam : today));
  const from = addDays(today, 1 - RECENT_DAYS);

  const load = useCallback(async (): Promise<{ day: DayLoad; recent: Logged[] }> => {
    const [day, loads] = await Promise.all([dailyLoadOf(db, current!.id, date), listSessionLoads(db, current!.id)]);
    return { day, recent: loads.filter((l) => l.date >= from && l.date <= today).reverse() };
  }, [db, current, date, from, today]);

  const { data, error, reload } = useAsyncLoad<{ day: DayLoad; recent: Logged[] }>({
    enabled: current != null,
    scopeKey: current ? `${current.id}:${date}` : null,
    db,
    load,
  });

  if (error) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <LoadFailed title={tr('每日负荷没加载出来')} error={error} onRetry={reload} />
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

  async function save(v: { rpe: number | null; minutes: number | null }) {
    try {
      await saveDailyLoad(db, current!.id, date, v);
      bumpDbVersion(db);
      reload();
    } catch (e) {
      Alert.alert(tr('没能记下这天的负荷'), String(e));
    }
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <Card style={{ gap: 6 }}>
          <View style={styles.dateRow}>
            <Pressable accessibilityRole="button" accessibilityLabel={tr('前一天')} hitSlop={8} onPress={() => setDate(addDays(date, -1))}>
              <Text style={styles.step}>{tr('‹ 前一天')}</Text>
            </Pressable>
            <Text style={text.heading}>{date === today ? tr('今天') : shortDate(date)}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr('后一天')}
              hitSlop={8}
              disabled={date >= today}
              onPress={() => setDate(addDays(date, 1))}
            >
              <Text style={[styles.step, date >= today && styles.off]}>{tr('后一天 ›')}</Text>
            </Pressable>
          </View>
          <Text style={text.caption}>{tr('负荷 = 整节课多累（RPE）× 训练时长（分钟）。有训练课的那天记在课里，别的日子记在这里。')}</Text>
        </Card>

        <DayEditor key={date} day={data.day} onSave={(v) => void save(v)} />

        <Card style={{ gap: 8 }}>
          <Text style={text.section}>{tr('最近 {n} 天记下的负荷', { n: RECENT_DAYS })}</Text>
          {data.recent.length === 0 && <Text style={text.muted}>{tr('这 {n} 天还没有负荷记录。', { n: RECENT_DAYS })}</Text>}
          {data.recent.map((r) => (
            <Pressable
              key={r.date}
              accessibilityRole="button"
              accessibilityLabel={tr('改 {date} 的负荷', { date: shortDate(r.date) })}
              onPress={() => setDate(r.date)}
              style={[styles.recentRow, r.date === date && styles.recentOn]}
            >
              <Text style={styles.recentDate}>{shortDate(r.date)}</Text>
              <Text style={text.caption}>
                {tr('RPE {rpe} · {minutes} 分钟', { rpe: rpeText(r.rpe), minutes: Math.round(r.minutes) })}
              </Text>
              <Text style={styles.recentLoad}>{Math.round(r.rpe * r.minutes)}</Text>
            </Pressable>
          ))}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

/** Whole or half RPE, the way it was typed (7.5 stays 7.5). */
const rpeText = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

/** One day's entry: the session's effort, its minutes, and what they come to. */
function DayEditor({ day, onSave }: { day: DayLoad; onSave: (v: { rpe: number | null; minutes: number | null }) => void }) {
  const [rpe, setRpe] = useState<number | null>(day.rpe);
  const [minutes, setMinutes] = useState(day.minutes != null ? String(day.minutes) : day.hint != null ? String(Math.round(day.hint)) : '');
  const typed = parseNumber(minutes);
  const load = sessionLoad(typed ?? null, rpe);
  const saved = day.rpe != null && day.minutes != null;
  const dirty = rpe !== day.rpe || (typed ?? null) !== day.minutes;

  return (
    <Card style={{ gap: 10 }}>
      <ScoreScale label={tr('整节课多累（RPE）')} value={rpe} onPick={setRpe} hint={tr('0 很轻松 · 10 用尽全力')} />
      <View style={styles.minutes}>
        <Text style={styles.minutesLabel}>{tr('训练时长')}</Text>
        <TextInput
          value={minutes}
          onChangeText={setMinutes}
          keyboardType="number-pad"
          accessibilityLabel={tr('训练时长（分钟）')}
          placeholder={day.hint != null ? String(Math.round(day.hint)) : tr('分钟')}
          placeholderTextColor={colors.textFaint}
          style={styles.minutesInput}
        />
        <Text style={text.caption}>{tr('分钟')}</Text>
      </View>
      {day.hint != null && day.minutes == null && (
        <Text style={text.caption}>{tr('这天的训练课记了 {n} 分钟，可以先照着填。', { n: Math.round(day.hint) })}</Text>
      )}
      {load != null && <Text style={text.section}>{tr('这天的负荷 {load}', { load: Math.round(load) })}</Text>}
      {load == null && (rpe == null || typed == null) && <Text style={text.muted}>{tr('点一下 RPE、填上分钟，这一天的负荷就出来了。')}</Text>}
      <Button
        label={saved && !dirty ? tr('已记下') : tr('保存这天的负荷')}
        disabled={load == null || (saved && !dirty)}
        onPress={() => onSave({ rpe, minutes: typed ?? null })}
      />
      {saved && <Button label={tr('清除这天的负荷')} variant="secondary" onPress={() => onSave({ rpe: null, minutes: null })} />}
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  dateRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  step: { color: colors.accent, fontSize: 14, paddingVertical: 4 },
  off: { color: colors.textFaint },
  minutes: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  minutesLabel: { color: colors.text, fontSize: 15 },
  minutesInput: { color: colors.text, fontSize: 20, width: 72, textAlign: 'center', paddingVertical: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.divider },
  recentOn: { opacity: 0.6 },
  recentDate: { color: colors.text, fontSize: 14, flex: 1 },
  recentLoad: { color: colors.text, fontSize: 15 },
});
