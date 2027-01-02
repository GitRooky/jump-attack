import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BlockReason, blockLabel, RetestCard, SuggestionCard } from '@/components/blocks';
import { Icon } from '@/components/Icon';
import { InjuryList } from '@/components/InjuryList';
import { AdjustmentNote, SessionItems, WeekStrip, type DayStatus } from '@/components/training';
import { FadeIn, Swap } from '@/components/motion';
import { useTabTopEdges } from '@/components/DemoBanner';
import { Button, Card, LoadFailed, Loading } from '@/components/ui';
import { saveRecoveryDay } from '@/db/recovery';
import { newSessionId } from '@/db/repo';
import { deleteDaySession, listDaySessionDates, saveSessionTemplate, clearDaySessions, type DaySessionRow } from '@/db/sessions';
import { listDaySets, setWeekMark } from '@/db/training';
import { addDays, daysBetween, mondayOf, shortDate, weekday, weekdayNames, type ISODate } from '@/domain/dates';
import { sessionAdvice, type AdviceItem } from '@/domain/advice';
import { isRetestWeek, nextBlockStart, retestCodes } from '@/domain/blocks';
import { blockPosition, missedThisWeek, nextSession, PHASE_NAMES, planDay, planFinished, planPosition, planWeekOf, planWeeks, plannedContacts, weekDays, weekMark } from '@/domain/plan';
import { plannedDayFor } from '@/domain/sessionPlan';
import { manualProblem, parseNumber } from '@/domain/entry';
import { APPROACH_TOUCH, getMetric } from '@/domain/metrics';
import { REACH_TESTS, type Reach } from '@/domain/reach';
import type { LoggedSet } from '@/domain/plan';
import { loadNote, loadOn } from '@/domain/load';
import { injuryStatus, jumpLevelOf, type InjuryEntry, type JumpLevel } from '@/domain/injury';
import { DELOAD_STREAK } from '@/domain/readiness';
import { STATUS_TEXT } from '@/domain/recovery';
import { decimal, tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import { acceptBlockSuggestion, declineBlockSuggestion, loadBlockAdvice, type BlockAdvice } from '@/state/blocks';
import {
  athleteProfileKey,
  bumpDbVersion,
  cachedDaySessions,
  cachedDiagnosis,
  cachedInjuries,
  cachedReadiness,
  cachedTraining,
  cachedTrainingLoads,
} from '@/state/dbCache';
import type { NamedLoad } from '@/state/load';
import { useSyncEpoch } from '@/state/sync';
import { beginWorkout, sessionFor, todayISO, type DayReadiness, type TrainingData } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, fonts, radius, text } from '@/theme';

type LoadLine = { text: string; high: boolean };
type Loaded = {
  data: TrainingData | null;
  readiness: DayReadiness & { streak: number };
  advice: BlockAdvice;
  injuries: InjuryEntry[];
  /** The two daily loads themselves: the advice rules read the numbers, the card reads their lines. */
  loads: NamedLoad[];
  /** Back-squat 1RM ÷ body mass from the diagnosis; null without both numbers. */
  squatRatio: number | null;
};

/** No day of the shown week has sessions of its own (while the day list is still loading). */
const EMPTY_DAYS: Set<ISODate> = new Set();

/** The day's own sessions, which days of its week have them, and the sets logged on it (for the item loads). */
type DayExtras = { rows: DaySessionRow[]; customDays: Set<ISODate>; sets: LoggedSet[] };
const EMPTY_SETS: LoggedSet[] = [];

export default function Train() {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const topEdges = useTabTopEdges();
  const today = todayISO();
  const [selected, setSelected] = useState<ISODate>(today);
  const [starting, setStarting] = useState(false);

  const load = useCallback(async (): Promise<Loaded> => {
    const athlete = current!;
    const day = todayISO();
    const [data, readiness, injuries, loads, diagnosis] = await Promise.all([
      cachedTraining(db, athlete.id, syncEpoch),
      cachedReadiness(db, athlete.id, day, syncEpoch),
      cachedInjuries(db, athlete.id, syncEpoch),
      cachedTrainingLoads(db, athlete.id, syncEpoch),
      cachedDiagnosis(db, athlete, syncEpoch),
    ]);
    const advice = data ? await loadBlockAdvice(db, athlete, data, day, syncEpoch) : { diagnosis: null, suggestion: null };
    const squatRatio = diagnosis.metrics.find((m) => m.key === 'squat_ratio')?.value ?? null;
    return { data, readiness, advice, injuries, loads, squatRatio };
  }, [db, current, syncEpoch]);

  const { data: loaded, error, reload } = useAsyncLoad<Loaded>({
    enabled: current != null,
    scopeKey: current ? `${current.id}:${today}` : null,
    cacheKey: current ? `train:${athleteProfileKey(current)}:${today}` : null,
    db,
    syncEpoch,
    load,
  });

  // The sessions the athlete arranged for the selected day, and which days of its week have sessions of their own.
  const loadDays = useCallback(async (): Promise<DayExtras> => {
    const athleteId = current!.id;
    const days = weekDays(selected);
    const [rows, customDays, sets] = await Promise.all([
      cachedDaySessions(db, athleteId, selected, syncEpoch),
      listDaySessionDates(db, athleteId, days[0], days[6]),
      listDaySets(db, athleteId, selected),
    ]);
    return { rows, customDays, sets };
  }, [db, current, selected, syncEpoch]);

  const { data: dayData, reload: reloadDays } = useAsyncLoad<DayExtras>({
    enabled: current != null,
    scopeKey: current ? `${current.id}:${selected}` : null,
    cacheKey: current ? `trainDays:${current.id}:${selected}` : null,
    db,
    syncEpoch,
    load: loadDays,
  });

  if (error) {
    return (
      <SafeAreaView style={[styles.screen, styles.center]}>
        <LoadFailed title={tr('训练没加载出来')} error={error} onRetry={reload} />
      </SafeAreaView>
    );
  }
  if (!loaded) {
    return (
      <SafeAreaView style={[styles.screen, styles.center]}>
        <Loading />
      </SafeAreaView>
    );
  }

  const { data, readiness, advice, injuries, loads, squatRatio } = loaded;
  const loadLines = loads.map((l) => loadNote(l.name, l.entries, today)).filter((n): n is LoadLine => n != null);

  return (
    <SafeAreaView style={styles.screen} edges={topEdges}>
      {/* Loading gives way to the page by fading, not by a hard cut. */}
      <FadeIn style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          {data ? (
            <PlanView
              data={data}
              readiness={readiness}
              advice={advice}
              injuries={injuries}
              loads={loads}
              squatRatio={squatRatio}
              bodyMassKg={current?.body_mass_kg ?? null}
              jumpLevel={jumpLevelOf(current?.jump_level)}
              today={today}
              selected={selected}
              onSelect={setSelected}
              starting={starting}
              dayRows={dayData?.rows ?? []}
              customDays={dayData?.customDays ?? EMPTY_DAYS}
              daySets={dayData?.sets ?? EMPTY_SETS}
              onSleepSaved={reload}
              onInjuriesChanged={reload}
              onSessionsChanged={() => {
                bumpDbVersion(db);
                reloadDays();
              }}
              onDeload={(week, deload) =>
                void (async () => {
                  setStarting(true);
                  try {
                    await setWeekMark(db, data.plan.id, week, deload);
                    bumpDbVersion(db);
                    reload();
                  } catch (e) {
                    Alert.alert(tr('没能记下这一周'), String(e));
                  } finally {
                    setStarting(false);
                  }
                })()
              }
              onSuggestion={async (accept) => {
                if (!advice.suggestion) return;
                setStarting(true);
                try {
                  if (accept) await acceptBlockSuggestion(db, data, advice.suggestion, advice.diagnosis, today);
                  else await declineBlockSuggestion(db, data, advice.suggestion, today);
                  bumpDbVersion(db);
                  reload();
                } catch (e) {
                  Alert.alert(tr('保存失败'), String(e));
                } finally {
                  setStarting(false);
                }
              }}
              onStart={async (date, makeUp) => {
                setStarting(true);
                try {
                  await beginWorkout(db, data, date, makeUp);
                  bumpDbVersion(db);
                  router.push({ pathname: '/workout/[date]', params: { date } });
                } catch (e) {
                  Alert.alert(tr('无法开始训练'), String(e));
                } finally {
                  setStarting(false);
                }
              }}
            />
          ) : (
            <>
              <Text style={text.title}>{tr('训练')}</Text>
              <ReadinessCard readiness={readiness} loads={loadLines} />
              <SleepCard readiness={readiness} onSaved={reload} />
              <Card style={{ gap: 12 }}>
                <Text style={text.section}>{tr('还没有训练计划')}</Text>
                <Text style={text.muted}>{tr('选一个模板，按你的训练日生成每周的训练。每次练之前测一次 CMJ，状态差时自动减量。')}</Text>
                <Button label={tr('选择训练计划')} onPress={() => router.push('/plan/new')} />
              </Card>
            </>
          )}
        </ScrollView>
      </FadeIn>
    </SafeAreaView>
  );
}

function PlanView({
  data,
  readiness,
  advice,
  injuries,
  loads,
  squatRatio,
  bodyMassKg,
  jumpLevel,
  today,
  selected,
  onSelect,
  starting,
  dayRows,
  customDays,
  daySets,
  onSleepSaved,
  onInjuriesChanged,
  onSessionsChanged,
  onStart,
  onDeload,
  onSuggestion,
}: {
  data: TrainingData;
  readiness: DayReadiness & { streak: number };
  advice: BlockAdvice;
  injuries: InjuryEntry[];
  loads: NamedLoad[];
  squatRatio: number | null;
  bodyMassKg: number | null;
  /** 训练水平: the row of the ground-contact guide today's contacts are read against. */
  jumpLevel: JumpLevel;
  today: ISODate;
  selected: ISODate;
  onSelect: (d: ISODate) => void;
  starting: boolean;
  /** The sessions the athlete arranged for the selected day; empty means the plan's own session. */
  dayRows: DaySessionRow[];
  /** Days of the shown week that have sessions of their own. */
  customDays: Set<ISODate>;
  /** The sets logged on the selected day: each item line reads its load off them (自重 when none). */
  daySets: LoggedSet[];
  /** Last night's sleep was typed in: the readiness, recovery and load lines are read again. */
  onSleepSaved: () => void;
  /** An injury was added, changed or deleted: the session, the advice and the list are read again. */
  onInjuriesChanged: () => void;
  /** A session was deleted or saved as a template: the list and the plan marks are read again. */
  onSessionsChanged: () => void;
  onStart: (date: ISODate, makeUp?: boolean) => void;
  /** Records the athlete's answer for one week (its Monday): deload or not. */
  onDeload: (week: ISODate, deload: boolean) => void;
  onSuggestion: (accept: boolean) => void;
}) {
  const db = useSQLiteContext();
  const [rowBusy, setRowBusy] = useState(false);
  const { plan, template, workouts } = data;
  const byDate = new Map(workouts.map((w) => [w.date, w]));
  const statusOf = (d: ISODate): DayStatus => {
    const w = byDate.get(d);
    if (w) return w.finishedAt ? 'done' : 'started';
    return planDay(template, plan, d) || customDays.has(d) ? 'planned' : 'rest';
  };

  const total = planWeeks(template);
  const week = planWeekOf(plan, today);
  const todayPlan = planDay(template, plan, today);
  const finished = planFinished(template, plan, today);
  const inDeload = planPosition(plan, today).inserted;
  const phase = todayPlan?.phase ?? template.weeks[Math.max(0, week) % template.weeks.length].phase;
  const block = blockPosition(plan, today);
  const blockSpec = block ? template.blocks?.[block.type].weeks[block.week] : undefined;
  const retest = block && !inDeload && isRetestWeek(template, block);
  const subtitle = finished
    ? tr('计划已完成')
    : daysBetween(plan.startDate, today) < 0
      ? tr('{startDate} 开始', { startDate: shortDate(plan.startDate) })
      : inDeload
        ? tr('插入的减量周 · 之后的计划顺延一周')
        : block
          ? blockLabel(block, blockSpec)
          : tr('第 {week}{p} 周 · {PHASE_NAMES}', { week: week + 1, p: total ? ` / ${total}` : '', PHASE_NAMES: PHASE_NAMES[phase] });
  // Whether this calendar week is a deload week is the athlete's call, asked once a week: undefined = not answered.
  const thisWeek = mondayOf(today);
  const weekDeload = weekMark(plan, today);
  const askWeek = weekDeload === undefined && daysBetween(plan.startDate, today) >= 0 && !finished;
  const suggestDeload = readiness.streak >= DELOAD_STREAK && !finished && weekDeload !== true;

  // The day's training: the athlete's own sessions when they arranged it, else the plan's session (a rest day with
  // sessions of its own is trained as arranged).
  const plannedDay = planDay(template, plan, selected);
  const planned = plannedDayFor(plannedDay, dayRows, selected, Math.max(0, planWeekOf(plan, selected)));
  const arranged = dayRows.length > 0;
  const workout = byDate.get(selected);
  const isToday = selected === today;
  const injury = injuryStatus(injuries, selected);
  const shown = planned ? sessionFor(planned, workout, isToday ? readiness.readiness : null, injury?.light) : null;
  // The load lines the readiness card shows; the advice rules read the same numbers behind them (domain/rules.ts).
  const loadLines = loads.map((l) => loadNote(l.name, l.entries, today)).filter((n): n is LoadLine => n != null);
  // The selected day's own load (RPE × minutes), logged on its workout, per session, or by hand in 登记每日负荷 —
  // one number per session, so a day of two sessions is their sum (domain/load.ts loadOn).
  const dayLoad = loadOn(loads.find((l) => l.key === 'session')?.entries ?? [], selected);
  // Today's session as it will be trained: what the jump rules read (foot contacts, depth jumps).
  const todayJump = isToday && shown ? { contacts: plannedContacts(shown.session), depthJump: shown.session.items.some((p) => p.code === 'depth_jump') } : null;
  const next = planned ? null : nextSession(template, plan, addDays(selected, 1));
  // A rest day today can take a session missed earlier this week.
  const missed = isToday && !planned ? missedThisWeek(template, plan, workouts.map((w) => w.date), today) : [];

  const athleteId = plan.athleteId;
  const dayName = isToday ? tr('今天') : shortDate(selected);
  /** Picks a template, a copy of the plan's session, or a blank one, and adds it to this day (app/session/templates.tsx). */
  const addSession = () => router.push({ pathname: '/session/templates', params: { date: selected } });

  async function saveAsTemplate(row: DaySessionRow) {
    if (rowBusy) return;
    setRowBusy(true);
    try {
      await saveSessionTemplate(db, athleteId, { name: row.name, focus: row.focus, items: row.items });
      Alert.alert(tr('存为模版了'), tr('「{name}」进了「我的模版」，哪天都能套用；它跟着备份文件走，另一台设备恢复后也在。', { name: row.name }));
    } catch (e) {
      Alert.alert(tr('保存失败'), String(e));
    } finally {
      setRowBusy(false);
    }
  }

  function removeSession(row: DaySessionRow) {
    Alert.alert(tr('删掉这节课？'), tr('「{name}」从{day}去掉，已经记下的组数还在。', { name: row.name, day: dayName }), [
      { text: tr('取消'), style: 'cancel' },
      {
        text: tr('删除'),
        style: 'destructive',
        onPress: () => {
          void (async () => {
            try {
              await deleteDaySession(db, athleteId, row.id);
              onSessionsChanged();
            } catch (e) {
              Alert.alert(tr('没能删除'), String(e));
            }
          })();
        },
      },
    ]);
  }

  function restorePlan() {
    Alert.alert(tr('恢复按计划？'), tr('{day}自排的课都去掉，回到计划的那一节。', { day: dayName }), [
      { text: tr('取消'), style: 'cancel' },
      {
        text: tr('恢复计划'),
        onPress: () => {
          void (async () => {
            try {
              await clearDaySessions(db, athleteId, selected);
              onSessionsChanged();
            } catch (e) {
              Alert.alert(tr('没能恢复'), String(e));
            }
          })();
        },
      },
    ]);
  }

  return (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('查看整个计划')} onPress={() => router.push('/plan')} style={styles.header}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={text.muted}>{subtitle}</Text>
          <Text style={text.heading}>{template.name}</Text>
        </View>
        <Icon name="chevronRight" size={18} color={colors.textMuted} />
      </Pressable>

      {block && plan.blocks && <BlockReason block={plan.blocks[block.index]} />}

      {advice.suggestion && (
        <SuggestionCard suggestion={advice.suggestion} busy={starting} onAccept={() => onSuggestion(true)} onDecline={() => onSuggestion(false)} />
      )}

      {retest && template.blocks && (
        <RetestCard codes={retestCodes(template, block.type, advice.diagnosis)} diagnosis={advice.diagnosis} nextStart={nextBlockStart(plan, today)} />
      )}

      <WeekStrip
        days={weekDays(selected)}
        today={today}
        selected={selected}
        statusOf={statusOf}
        onSelect={onSelect}
        onShift={(n) => onSelect(addDays(selected, n * 7))}
      />

      {isToday && <ReadinessCard readiness={readiness} loads={loadLines} />}

      {isToday && <SleepCard readiness={readiness} onSaved={onSleepSaved} />}

      {isToday && (
        <Card style={{ gap: 6 }}>
          <Text style={[text.section, injury?.light === 'stop' && { color: colors.warn }]}>{tr('本次课伤病')}</Text>
          {/* 一个部位一行，加 / 改 / 删都在这儿；写的是同一张 injury 表（建议、训练页、历史 → 伤病都读它）。 */}
          <InjuryList entries={injuries} today={today} onChange={onInjuriesChanged} />
          <Pressable accessibilityRole="button" onPress={() => router.push('/injury')}>
            <Text style={styles.injuryLink}>{tr('打开伤病记录 ›')}</Text>
          </Pressable>
        </Card>
      )}

      {isToday && askWeek && (
        <Card style={{ gap: 10 }}>
          <Text style={text.section}>{tr('这周是减载周吗？')}</Text>
          <Text style={text.muted}>{tr('每周都要你来说一次：是的话这一周按减载练（组数约 −40%，RPE −1.5，取消最大强度），不是就照计划练。')}</Text>
          <View style={styles.weekChoice}>
            <Button label={tr('是，减载')} onPress={() => onDeload(thisWeek, true)} busy={starting} style={styles.weekBtn} />
            <Button label={tr('不，照计划')} variant="secondary" onPress={() => onDeload(thisWeek, false)} busy={starting} style={styles.weekBtn} />
          </View>
        </Card>
      )}

      {isToday && suggestDeload && (
        <Card style={styles.deload}>
          <Text style={[text.section, { color: colors.warn }]}>{tr('建议把这周当减载周')}</Text>
          <Text style={text.muted}>{tr('最近 {streak} 次测量都有疲劳信号。减载周组数约 −40%，RPE −1.5，取消最大强度；要不要减载由你决定。', { streak: readiness.streak })}</Text>
          <Button label={tr('把本周设为减载周')} onPress={() => onDeload(thisWeek, true)} busy={starting} />
        </Card>
      )}

      {isToday && (
        <AdviceCard
          items={sessionAdvice({
            today,
            readiness,
            injury,
            loads,
            deloadWeek: weekDeload === true,
            daysToGoal: plan.goalDate ? daysBetween(today, plan.goalDate) : null,
            plan: todayJump,
            jumpLevel,
            squatRatio,
            bodyMassKg,
            reach: workouts.map((w) => ({ date: w.date, reach: w.reach })),
          })}
        />
      )}

      <Swap id={selected}>
        <Card style={{ gap: 12 }}>
          <View style={styles.dayHead}>
            <Text style={text.muted}>{isToday ? tr('今天') : shortDate(selected)}</Text>
            {workout?.finishedAt ? <Text style={[styles.tag, { color: colors.good }]}>{tr('已完成')}</Text> : workout ? <Text style={[styles.tag, { color: colors.warn }]}>{tr('进行中')}</Text> : null}
          </View>
          {planned && shown ? (
            <>
              {arranged ? (
                <View style={{ gap: 10 }}>
                  <Text style={text.muted}>
                    {dayRows.length > 1 ? tr('自排的 {n} 节课', { n: dayRows.length }) : tr('自排的一节课')}
                    {plannedDay?.goal === 'taper' ? tr(' · 赛前减量：量减半，强度不变') : ''}
                  </Text>
                  {dayRows.map((s) => (
                    <View key={s.id} style={styles.sessionCard}>
                      <View style={styles.sessionHead}>
                        <Text style={[text.section, { flex: 1 }]}>{s.name}</Text>
                        <Pressable accessibilityRole="button" accessibilityLabel={tr('编辑这节课')} onPress={() => router.push({ pathname: '/session/edit', params: { date: selected, id: String(s.id) } })}>
                          <Text style={styles.rowLink}>{tr('编辑')}</Text>
                        </Pressable>
                        <Pressable accessibilityRole="button" accessibilityLabel={tr('存为模版')} onPress={() => void saveAsTemplate(s)}>
                          <Text style={styles.rowLink}>{tr('存为模版')}</Text>
                        </Pressable>
                        <Pressable accessibilityRole="button" accessibilityLabel={tr('删除这节课')} onPress={() => removeSession(s)}>
                          <Text style={[styles.rowLink, { color: colors.warn }]}>{tr('删除')}</Text>
                        </Pressable>
                      </View>
                      {s.focus ? <Text style={text.caption}>{s.focus}</Text> : null}
                      <SessionItems session={{ code: 'S', name: s.name, focus: s.focus, items: s.items }} sets={daySets} />
                    </View>
                  ))}
                  <View style={styles.sessionFoot}>
                    <Pressable accessibilityRole="button" onPress={addSession}>
                      <Text style={styles.rowLink}>{tr('＋ 再加一节课')}</Text>
                    </Pressable>
                    {plannedDay && (
                      <Pressable accessibilityRole="button" onPress={restorePlan}>
                        <Text style={styles.rowLink}>{tr('恢复按计划')}</Text>
                      </Pressable>
                    )}
                  </View>
                </View>
              ) : (
                <>
                  <View style={{ gap: 2 }}>
                    <Text style={text.heading}>
                      {planned.session.code} · {planned.session.name}
                    </Text>
                    <Text style={text.muted}>
                      {planned.session.focus} ·{' '}
                      {planned.goal === 'test'
                        ? tr('目标日')
                        : planned.goal === 'taper'
                          ? tr('赛前减量：量减半，强度不变')
                          : planned.block && !planned.inserted && template.blocks?.[planned.block.type].weeks[planned.block.week].retest
                            ? tr('减量复测周')
                            : PHASE_NAMES[planned.phase]}
                      {planned.inserted && !planned.goal ? tr('（疲劳后插入）') : ''}
                    </Text>
                  </View>
                  <SessionItems session={shown.session} sets={daySets} />
                  <Pressable accessibilityRole="button" onPress={addSession}>
                    <Text style={styles.rowLink}>{tr('＋ 加一节课（自排这天的训练）')}</Text>
                  </Pressable>
                </>
              )}
              <AdjustmentNote
                adjustments={shown.adjustments}
                reason={workout ? workout.reason : readiness.signals.join(tr('；')) || null}
                dropPct={workout ? workout.cmjDrop : readiness.dropPct}
                injuryReasons={injury?.reasons}
              />
              {planned.goal === 'test' ? (
                <TestDayActions today={isToday} />
              ) : daysBetween(selected, today) >= 0 ? (
                <>
                  <Button
                    label={workout?.finishedAt ? tr('查看训练记录') : workout ? tr('继续训练') : isToday ? tr('开始训练') : tr('补记这次训练')}
                    variant={workout?.finishedAt ? 'secondary' : 'primary'}
                    busy={starting}
                    // Every week, before its first session: is this a deload week?
                    disabled={isToday && askWeek && !workout}
                    onPress={() => onStart(selected)}
                  />
                  {isToday && askWeek && !workout && <Text style={text.caption}>{tr('先回答上面「这周是减载周吗？」，再开始今天的训练。')}</Text>}
                </>
              ) : (
                <Text style={text.caption}>{tr('到那天再开始')}</Text>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={dayLoad != null ? tr('改这天的负荷') : tr('登记这天的负荷')}
                onPress={() => router.push({ pathname: '/dailyload', params: { date: selected } })}
              >
                <Text style={styles.rowLink}>
                  {dayLoad != null
                    ? tr('这天的负荷 {load}（RPE × 分钟）· 改 ›', { load: Math.round(dayLoad) })
                    : tr('登记这天的负荷 ›')}
                </Text>
              </Pressable>
              <ReachLink date={selected} reach={workout?.reach ?? null} onStart={onStart} />
            </>
          ) : (
            <View style={{ gap: 4 }}>
              <Text style={text.heading}>{finished && daysBetween(selected, today) <= 0 ? tr('计划已完成') : tr('休息日')}</Text>
              <Text style={text.muted}>
                {next ? tr('下次：{date} · {code} {name}', { date: shortDate(next.date), code: next.session.code, name: next.session.name }) : finished ? tr('测一次 CMJ 看看提升，再选下一个计划。') : ''}
              </Text>
              {missed.map((m) => (
                <View key={m.date} style={styles.makeUp}>
                  <Text style={text.body}>{tr('周{day}的 {code} · {name} 还没练', { day: weekdayNames()[weekday(m.date) - 1], code: m.session.code, name: m.session.name })}</Text>
                  <Button label={tr('今天补练')} variant="secondary" busy={starting} onPress={() => onStart(m.date, true)} />
                </View>
              ))}
              {daysBetween(selected, today) >= 0 && (
                <>
                  <Pressable accessibilityRole="button" onPress={addSession}>
                    <Text style={styles.rowLink}>{tr('＋ 加一节课（休息日也能自己排）')}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={dayLoad != null ? tr('改这天的负荷') : tr('登记这天的负荷')}
                    onPress={() => router.push({ pathname: '/dailyload', params: { date: selected } })}
                  >
                    <Text style={styles.rowLink}>
                      {dayLoad != null
                        ? tr('这天的负荷 {load}（RPE × 分钟）· 改 ›', { load: Math.round(dayLoad) })
                        : tr('登记这天的负荷 ›')}
                    </Text>
                  </Pressable>
                  <ReachLink date={selected} reach={workout?.reach ?? null} onStart={onStart} />
                </>
              )}
            </View>
          )}
        </Card>
      </Swap>
    </>
  );
}

/** What to watch in today's session (domain/advice.ts): read before starting, not during. */
function AdviceCard({ items }: { items: AdviceItem[] }) {
  const [open, setOpen] = useState(false);
  return (
    <Card style={{ gap: 8 }}>
      <Button label={open ? tr('收起训练建议') : tr('训练建议')} variant="secondary" onPress={() => setOpen((o) => !o)} />
      {open &&
        items.map((item) => (
          <Text key={item.text} style={[text.muted, item.level === 'warn' && { color: colors.warn }, item.level === 'good' && { color: colors.good }]}>
            · {item.text}
          </Text>
        ))}
    </Card>
  );
}

/** The goal day is the real test: the touch test, then attempts at the rim. Nothing to tick off as a workout. */
function TestDayActions({ today }: { today: boolean }) {
  if (!today) return <Text style={text.caption}>{tr('到那天：热身，测助跑摸高，再去篮下试扣。')}</Text>;
  return (
    <View style={{ gap: 10 }}>
      <Button label={tr('测助跑摸高')} onPress={() => router.push({ pathname: '/measure/capture', params: { metric: APPROACH_TOUCH.code, session: newSessionId(), from: 'train' } })} />
      <Button label={tr('记扣篮尝试')} variant="secondary" onPress={() => router.push('/attempts')} />
    </View>
  );
}

function ReadinessCard({ readiness, loads }: { readiness: DayReadiness; loads: LoadLine[] }) {
  const testCmj = () => router.push({ pathname: '/measure/capture', params: { metric: 'cmj', session: newSessionId(), from: 'train' } });

  if (readiness.today == null) {
    return (
      <Card style={styles.readiness}>
        <View style={{ flex: 1, gap: 4 }}>
          {readiness.readiness === 'fatigued' ? (
            <>
              <Text style={[styles.readinessLabel, { color: colors.warn }]}>{tr('疲劳信号')}</Text>
              <RecoveryLine readiness={readiness} />
              <Text style={text.muted}>{tr('{signals}，今天已自动减量。', { signals: readiness.signals.join(tr('；')) })}</Text>
            </>
          ) : (
            <>
              <Text style={text.section}>{tr('今日准备度')}</Text>
              <RecoveryLine readiness={readiness} />
              <Text style={text.muted}>{tr('练之前测一次 CMJ，状态差的话今天的训练会自动减量。')}</Text>
            </>
          )}
          <LoadLines loads={loads} />
        </View>
        <Button label={tr('测 CMJ')} onPress={testCmj} style={{ paddingHorizontal: 18 }} />
      </Card>
    );
  }

  const label = { ready: tr('状态正常'), fatigued: tr('疲劳信号'), unknown: tr('基线不足') }[readiness.readiness];
  const color = { ready: colors.good, fatigued: colors.warn, unknown: colors.textMuted }[readiness.readiness];
  const detail =
    readiness.readiness === 'fatigued'
      ? tr('{signals}，今天已自动减量', { signals: readiness.signals.join(tr('；')) })
      : readiness.readiness === 'unknown'
        ? tr('至少要有 3 天的 CMJ 记录才能判断，先照计划练。')
        : tr('CMJ 比近期均值{p} {dropPct}%', { p: readiness.dropPct > 0 ? tr('低') : tr('高'), dropPct: decimal(Math.abs(readiness.dropPct * 100), 1) });

  return (
    <Card style={styles.readiness}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={[styles.readinessLabel, { color }]}>{label}</Text>
        <RecoveryLine readiness={readiness} />
        <Text style={text.muted}>{detail}</Text>
        <LoadLines loads={loads} />
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={tr('再测一次 CMJ')} onPress={testCmj} style={{ alignItems: 'flex-end' }}>
        <Text style={styles.cmj}>
          {decimal(readiness.today, 1)}
          <Text style={styles.cmjUnit}> cm</Text>
        </Text>
        <Text style={text.caption}>{tr('今日 CMJ 均值')}</Text>
      </Pressable>
    </Card>
  );
}

/** Training load this week against usual (domain/load.ts); well above usual counts only with another signal. */
function LoadLines({ loads }: { loads: LoadLine[] }) {
  return (
    <>
      {loads.map((l) => (
        <Text key={l.text} style={[text.caption, l.high && { color: colors.warn }]}>
          {l.text}
        </Text>
      ))}
      <Pressable accessibilityRole="button" onPress={() => router.push('/load')}>
        <Text style={styles.loadLink}>{tr('生成负荷曲线 ›')}</Text>
      </Pressable>
    </>
  );
}

/**
 * Last night's sleep, the first line of the readiness card: sleep is the signal the day is read from, so its own
 * numbers and status come before the CMJ detail (domain/recovery.ts).
 */
function RecoveryLine({ readiness }: { readiness: DayReadiness }) {
  const r = readiness.recovery;
  const n = r.lastNight;
  const slept = [n.sleep != null ? tr('{h} 小时', { h: decimal(n.sleep, 1) }) : null, n.sleepScore != null ? tr('分数 {s}', { s: Math.round(n.sleepScore) }) : null]
    .filter(Boolean)
    .join(tr(' · '));
  const color = r.status === 'poor' ? colors.warn : r.status === 'good' ? colors.good : colors.textMuted;
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={tr('昨晚睡眠')} onPress={() => router.push('/recovery')}>
      <Text style={[text.caption, { color }]}>
        {r.status === 'unknown' || !slept
          ? tr('记录昨晚睡眠，判断会更准 ›')
          : tr('昨晚睡眠 {slept}（{label}）›', { slept, label: STATUS_TEXT[r.status].label })}
      </Text>
    </Pressable>
  );
}

/**
 * The session's touch heights by run-up (domain/reach.ts) are typed in on the workout screen — between sets or after
 * the session — so the day's card says what was recorded and leads there. A day without a workout starts one on the
 * way (beginWorkout hands back the one that is already there).
 */
function ReachLink({ date, reach, onStart }: { date: ISODate; reach: Reach | null; onStart: (date: ISODate) => void }) {
  const line = REACH_TESTS.filter((t) => reach?.[t.key] != null)
    .map((t) => `${t.short} ${decimal(reach![t.key]!, 1)}`)
    .join(' · ');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={line ? tr('改这天的摸高') : tr('记这天的摸高')} onPress={() => onStart(date)}>
      <Text style={styles.rowLink}>
        {line ? tr('这天的摸高 {line} cm · 改 ›', { line }) : tr('记这天的摸高（原地 / 一步 / 两步 / 三步）›')}
      </Text>
    </Pressable>
  );
}

/**
 * 昨晚睡眠 typed in on the training tab: the two numbers the day is read from (domain/recovery.ts). Sleep decides
 * whether today is cut back, so it can be filled in right here; 恢复 keeps the imports and the other days.
 */
function SleepCard({ readiness, onSaved }: { readiness: DayReadiness; onSaved: () => void }) {
  const db = useSQLiteContext();
  const { current } = useAthlete();
  const today = todayISO();
  const last = readiness.recovery.lastNight;
  // What was typed is kept beside the values on file, so a save that lands shows the new numbers.
  const savedKey = `${last.sleep}|${last.sleepScore}`;
  const [draft, setDraft] = useState<{ key: string; sleep: string; score: string }>({
    key: savedKey,
    sleep: last.sleep != null ? String(last.sleep) : '',
    score: last.sleepScore != null ? String(last.sleepScore) : '',
  });
  const [saving, setSaving] = useState(false);
  const sleepText = draft.key === savedKey ? draft.sleep : last.sleep != null ? String(last.sleep) : '';
  const scoreText = draft.key === savedKey ? draft.score : last.sleepScore != null ? String(last.sleepScore) : '';
  const edit = (next: { sleep?: string; score?: string }) =>
    setDraft({ key: savedKey, sleep: next.sleep ?? sleepText, score: next.score ?? scoreText });

  const sleep = parseNumber(sleepText);
  const score = parseNumber(scoreText);
  const problem =
    (sleep != null ? manualProblem(getMetric('rec_sleep')!, sleep) : null) ?? (score != null ? manualProblem(getMetric('rec_sleep_score')!, score) : null);
  const dirty = sleep !== last.sleep || score !== last.sleepScore;

  async function save() {
    if (!current || !dirty || problem) return;
    setSaving(true);
    try {
      await saveRecoveryDay(db, current.id, { date: today, sleep, sleepScore: score });
      bumpDbVersion(db);
      onSaved();
    } catch (e) {
      Alert.alert(tr('保存失败'), String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card style={{ gap: 8 }}>
      <Text style={text.section}>{tr('昨晚睡眠')}</Text>
      <View style={styles.sleepRow}>
        <TextInput
          value={sleepText}
          onChangeText={(t) => edit({ sleep: t })}
          keyboardType="decimal-pad"
          placeholder="—"
          placeholderTextColor={colors.textFaint}
          accessibilityLabel={tr('睡眠（小时）')}
          style={styles.sleepInput}
        />
        <Text style={text.caption}>{tr('小时')}</Text>
        <TextInput
          value={scoreText}
          onChangeText={(t) => edit({ score: t })}
          keyboardType="number-pad"
          placeholder="—"
          placeholderTextColor={colors.textFaint}
          accessibilityLabel={tr('睡眠分数')}
          style={styles.sleepInput}
        />
        <Text style={text.caption}>{tr('分数')}</Text>
        <Button label={tr('保存')} onPress={save} busy={saving} disabled={!dirty || problem != null} style={styles.sleepSave} />
      </View>
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      <Text style={text.caption}>{tr('睡了几小时、手表的睡眠分数，都算进今天的准备度。')}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, paddingTop: 28, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  makeUp: { gap: 8, marginTop: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.divider },
  dayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tag: { fontSize: 12, fontWeight: '700' },
  readiness: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radius.card },
  readinessLabel: { fontSize: 17, fontWeight: '700' },
  deload: { gap: 10, borderWidth: 1, borderColor: colors.warn },
  weekChoice: { flexDirection: 'row', gap: 10 },
  weekBtn: { flex: 1 },
  injuryLink: { color: colors.accent, fontSize: 14, paddingVertical: 4 },
  loadLink: { color: colors.accent, fontSize: 13, paddingTop: 2 },
  sessionCard: { gap: 4, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider },
  sessionHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sessionFoot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 },
  rowLink: { color: colors.accent, fontSize: 14, paddingVertical: 4 },
  sleepRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sleepInput: { width: 72, height: 44, borderRadius: 12, backgroundColor: colors.surfaceRaised, color: colors.text, fontFamily: fonts.numeric, fontSize: 22, textAlign: 'center' },
  sleepSave: { marginLeft: 'auto', paddingHorizontal: 16 },
  problem: { color: colors.warn, fontSize: 13 },
  cmj: { color: colors.text, fontFamily: fonts.numericBold, fontSize: 32 },
  cmjUnit: { color: colors.textMuted, fontSize: 14 },
});
