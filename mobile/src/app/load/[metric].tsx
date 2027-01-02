import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, Card, Chip, Empty, LoadFailed, Loading } from '@/components/ui';
import { setJumpLevel } from '@/db/repo';
import { addDays, shortDate } from '@/domain/dates';
import { JUMP_LEVEL_NAMES, JUMP_LEVELS, jumpCap, jumpFloor, jumpLevelOf, type JumpLevel } from '@/domain/injury';
import { MONOTONY_HIGH } from '@/domain/load';
import { decimal, tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { loadCurves, type LoadCurves } from '@/state/load';
import { todayISO } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, fonts, text } from '@/theme';

/** The three week metrics the load screen (app/load.tsx) leads into: what each one means, and the numbers behind it. */
type Metric = 'monotony' | 'contacts' | 'rpe';
const METRICS: Metric[] = ['monotony', 'contacts', 'rpe'];

const titleOf = (m: Metric) => (m === 'monotony' ? tr('负荷单调性') : m === 'contacts' ? tr('跳跃触地') : tr('RPE 记录'));

const weekRange = (data: LoadCurves) => tr('这周（{from} – {to}）', { from: data.rpe.from, to: data.rpe.to });

/**
 * 一个指标点进来：它是什么意思、怎么算、依据哪本书，和这周的数字。The three come off the same weekly read as the
 * load screen's 最近 7 天 card (domain/load.ts weekLoad / rpeCoverage): the 7 days ending yesterday, today excluded.
 */
export default function LoadMetricScreen() {
  const { metric } = useLocalSearchParams<{ metric?: string }>();
  const kind = METRICS.find((m) => m === metric) ?? null;
  const db = useSQLiteContext();
  const { current, reload: reloadAthlete } = useAthlete();
  const today = todayISO();
  const from = addDays(today, 1 - 28);
  const level = jumpLevelOf(current?.jump_level);

  const load = useCallback(() => loadCurves(db, current!.id, from, today), [db, current, from, today]);
  const { data, error, reload } = useAsyncLoad<LoadCurves>({
    enabled: current != null && kind != null,
    scopeKey: current && kind ? `${current.id}:${kind}:${today}:${level}` : null,
    db,
    load,
  });

  if (kind == null) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <Empty title={tr('没有这个指标')} />
      </SafeAreaView>
    );
  }
  if (error) {
    return (
      <SafeAreaView style={styles.screen} edges={['bottom']}>
        <LoadFailed title={tr('这个指标没加载出来')} error={error} onRetry={reload} />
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

  /** 训练水平: written to the athlete row, so the advice and the finish card read the same level. */
  async function pickLevel(next: JumpLevel) {
    if (!current) return;
    await setJumpLevel(db, current.id, next);
    await reloadAthlete();
    reload();
  }

  return (
    <SafeAreaView style={styles.screen} edges={['bottom']}>
      <Stack.Screen options={{ title: titleOf(kind) }} />
      <ScrollView contentContainerStyle={styles.content}>
        {kind === 'monotony' && <MonotonyBody data={data} />}
        {kind === 'contacts' && <ContactsBody data={data} level={level} onPick={pickLevel} />}
        {kind === 'rpe' && <RpeBody data={data} />}
      </ScrollView>
    </SafeAreaView>
  );
}

/** 负荷单调性: Foster's monotony and strain over the last complete week, and what they say. */
function MonotonyBody({ data }: { data: LoadCurves }) {
  const w = data.week;
  const prev = data.prevWeek;
  return (
    <>
      <Card style={{ gap: 6 }}>
        <Text style={text.section}>{weekRange(data)}</Text>
        {w ? (
          <>
            <Text style={styles.big}>{w.monotony != null ? decimal(w.monotony, 1) : '—'}</Text>
            {w.monotony != null ? (
              <Text style={text.caption}>{tr('单调性 = 日均 ÷ 标准差；超过 {MONOTONY_HIGH} 算单调。', { MONOTONY_HIGH })}</Text>
            ) : (
              <Text style={text.caption}>{tr('这 7 天每天的负荷都一样，标准差是 0，算不出单调性——这也是一种单调。')}</Text>
            )}
            <Text style={text.muted}>
              {tr('合计 {total} · 日均 {mean} · 标准差 {sd} · strain {strain}', {
                total: Math.round(w.total),
                mean: decimal(w.mean, 1),
                sd: decimal(w.sd, 1),
                strain: w.strain != null ? Math.round(w.strain) : '—',
              })}
            </Text>
            <Text style={text.muted}>
              {tr('{days} 天有训练。', { days: w.daysWithLoad })}
              {prev
                ? tr('前 7 天：合计 {total}，单调性 {m}。', { total: Math.round(prev.total), m: prev.monotony != null ? decimal(prev.monotony, 1) : '—' })
                : tr('前 7 天没有记录。')}
            </Text>
          </>
        ) : (
          <Text style={text.muted}>{tr('这 7 天没有带 RPE 和时长的训练课。')}</Text>
        )}
      </Card>
      <Card style={{ gap: 6 }}>
        <Text style={text.section}>{tr('这是什么意思')}</Text>
        <Text style={text.muted}>
          {tr('一周里每天的训练量有多平。每天都练成差不多的量，单调性就高：Foster 的经验是超过 2 值得留意——不是不能练，而是少了轻松日和强度日的起伏。它不预测伤病，只是提醒别把一周练成同一个量。')}
        </Text>
        <Text style={text.caption}>
          {tr('怎么算：最近 7 天（到昨天）每天的负荷，没练的日子按 0 计，取日均 ÷ 标准差；strain = 7 天合计 × 单调性。每天的负荷是整节课 RPE × 时长。')}
        </Text>
        <Text style={text.caption}>{tr('依据：Foster 1998（session RPE，周单调性与 strain）')}</Text>
      </Card>
    </>
  );
}


/** 跳跃触地: the last week's ground contacts against the NSCA guide of the athlete's training level. */
function ContactsBody({ data, level, onPick }: { data: LoadCurves; level: JumpLevel; onPick: (l: JumpLevel) => void }) {
  const c = data.contacts;
  return (
    <>
      <Card style={{ gap: 6 }}>
        <Text style={text.section}>{weekRange(data)}</Text>
        {c ? (
          <>
            <Text style={styles.big}>{tr('{n} 次', { n: Math.round(c.total) })}</Text>
            <Text style={text.muted}>{tr('{days} 天有跳跃。', { days: c.daysWithLoad })}</Text>
          </>
        ) : (
          <Text style={text.muted}>{tr('这 7 天没有跳跃记录。')}</Text>
        )}
      </Card>
      <Card style={{ gap: 8 }}>
        <Text style={text.section}>{tr('你的训练水平')}</Text>
        <View style={styles.chips}>
          {JUMP_LEVELS.map((l) => (
            <Chip
              key={l}
              label={JUMP_LEVEL_NAMES[l]}
              selected={level === l}
              onPress={() => onPick(l)}
              accessibilityLabel={tr('训练水平选 {level}', { level: JUMP_LEVEL_NAMES[l] })}
            />
          ))}
        </View>
        <Text style={text.caption}>
          {tr('{level}：每节参考 {low}–{high} 次，超过 {cap} 次会提醒；下肢有伤时按低一档看。', {
            level: JUMP_LEVEL_NAMES[level],
            low: jumpFloor(level),
            high: jumpCap(level),
            cap: jumpCap(level),
          })}
        </Text>
      </Card>
      <Card style={{ gap: 6 }}>
        <Text style={text.section}>{tr('这是什么意思')}</Text>
        <Text style={text.muted}>
          {tr('每次起跳落地，膝和跟腱都要接住一次冲击；脚下挨的这一次次冲击，就是它们这一周的负荷。NSCA 按训练水平给每节课的触地参考：初级 80–100、中级 100–120、高级 120–140 次；超了就拆成两次课，或减掉几组。')}
        </Text>
        <Text style={text.caption}>
          {tr('怎么算：记下来的跳跃组次数（单侧动作每一次算两次）加上跳跃测试的试跳次数，一天加起来。这一页的最近 7 天不含今天。')}
        </Text>
        <Text style={text.caption}>{tr('依据：NSCA《Essentials of Strength Training and Conditioning》第 5 版，表 19.6（每节课的脚触地次数）')}</Text>
      </Card>
    </>
  );
}


/** RPE 记录: how many of the last seven days have a session RPE, and a 补录 button for each day without one. */
function RpeBody({ data }: { data: LoadCurves }) {
  const r = data.rpe;
  return (
    <>
      <Card style={{ gap: 6 }}>
        <Text style={text.section}>{weekRange(data)}</Text>
        <Text style={styles.big}>{`${r.logged}/${r.days}`}</Text>
        <Text style={text.caption}>{tr('最近 7 天里有 RPE 和时长的天数。')}</Text>
        {r.missing.length ? (
          r.missing.map((d) => (
            <View key={d} style={styles.missingRow}>
              <Text style={text.muted}>{shortDate(d)}</Text>
              <Button label={tr('补录 {date}', { date: d })} variant="secondary" onPress={() => router.push({ pathname: '/dailyload', params: { date: d } })} />
            </View>
          ))
        ) : (
          <Text style={text.muted}>{tr('这 7 天每天都记了。')}</Text>
        )}
      </Card>
      <Card style={{ gap: 6 }}>
        <Text style={text.section}>{tr('这是什么意思')}</Text>
        <Text style={text.muted}>
          {tr('一节课的 RPE × 时长就是那天的负荷。负荷比要 28 天的记录才算得出来；这一周缺了几天，急性（7 天）和慢性（28 天）都会比你实际练的低。Foster 的建议是课后 30 分钟左右再回忆整节课的 RPE 和时长，比刚停下就填准。缺的那天可以补录。')}
        </Text>
        <Text style={text.caption}>{tr('怎么算：最近 7 天（到昨天）里记了 RPE 和时长的天数，一天多节课时每节各记一次。')}</Text>
        <Text style={text.caption}>{tr('依据：Foster 2001（session RPE 的采集时机）')}</Text>
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 16, gap: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  big: { color: colors.text, fontSize: 34, fontFamily: fonts.numeric },
  missingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
});

