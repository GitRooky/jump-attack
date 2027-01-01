import { Link, router, type Href } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DayStateRow } from '@/components/dunk';
import { DunkSummary } from '@/components/DunkPanel';
import { openDunkTest } from '@/components/dunkTests';
import { Icon, type IconName } from '@/components/Icon';
import { nextLayout, PressScale, Rise, Turn } from '@/components/motion';
import { ScoreScale } from '@/components/ScoreScale';
import { ReachHero } from '@/components/ReachHero';
import { AdjustmentNote } from '@/components/training';
import { useDemoActions, useTabTopEdges } from '@/components/DemoBanner';
import { Button, Card, LoadFailed, Loading } from '@/components/ui';
import { listInjuries, saveInjury } from '@/db/injury';
import { dayState, RIM_CM, type DayState, type DunkDiagnosis } from '@/domain/dunk';
import { addDays, shortDate, type ISODate } from '@/domain/dates';
import { attemptSummary, BALL_NAME, type AttemptSummary } from '@/domain/dunkAttempts';
import { injuryStatus, PAIN_HINT, PAIN_LIMIT, recentInjuries, siteName, type InjuryEntry } from '@/domain/injury';
import { nextSession, planDay, planFinished } from '@/domain/plan';
import { CATEGORIES, SUPPORT_CATEGORIES, type CategoryDef } from '@/domain/metrics';
import { tr } from '@/i18n';
import { useAthlete } from '@/state/athlete';
import {
  athleteProfileKey,
  bumpDbVersion,
  cachedDiagnosis,
  cachedDunkAttempts,
  cachedInjuries,
  cachedReadiness,
  cachedTraining,
} from '@/state/dbCache';
import { loadGoalSummary } from '@/state/goal';
import { useSyncEpoch } from '@/state/sync';
import { beginWorkout, sessionFor, todayISO, type DayReadiness, type TrainingData } from '@/state/training';
import { useAsyncLoad } from '@/state/useAsyncLoad';
import { colors, radius, text } from '@/theme';

type Goal = { diagnosis: DunkDiagnosis; state: DayState; attempts: AttemptSummary | null; due: GoalText; readiness: DayReadiness; training: TrainingData | null };
type HomeData = { goal: Goal; injuries: InjuryEntry[] };

const MAIN_CATEGORIES = CATEGORIES.filter((c) => !SUPPORT_CATEGORIES.includes(c.key));
const SUPPORT_CATEGORY_LIST = CATEGORIES.filter((c) => SUPPORT_CATEGORIES.includes(c.key));

/** Leads with how far the athlete is from dunking; every module below serves that. */
export default function Home() {
  const db = useSQLiteContext();
  const { current, error: athleteError, reload: reloadAthlete } = useAthlete();
  const syncEpoch = useSyncEpoch();
  const topEdges = useTabTopEdges();
  const demo = useDemoActions();
  const [starting, setStarting] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const today = todayISO();
  const openMe = useCallback(() => router.push('/me'), []);

  const load = useCallback(async (): Promise<HomeData> => {
    const athlete = current!;
    const day = todayISO();
    const [diagnosis, readiness, attempts, training, entries] = await Promise.all([
      cachedDiagnosis(db, athlete, syncEpoch),
      cachedReadiness(db, athlete.id, day, syncEpoch),
      cachedDunkAttempts(db, athlete.id, syncEpoch),
      cachedTraining(db, athlete.id, syncEpoch),
      cachedInjuries(db, athlete.id, syncEpoch),
    ]);
    const due = await loadGoalSummary(db, athlete, diagnosis, day);
    return {
      injuries: entries,
      goal: {
        diagnosis,
        state: dayState(readiness),
        // The goal setup first; practice at a lower rim or with a smaller ball when that is all there is.
        attempts: attemptSummary(attempts, { rimCm: athlete.rim_height_cm ?? RIM_CM, ball: 'basketball' }) ?? attemptSummary(attempts),
        due,
        readiness,
        training,
      },
    };
  }, [db, current, syncEpoch]);

  const { data: loaded, error, reload, setData: setLoaded } = useAsyncLoad<HomeData>({
    enabled: current != null,
    scopeKey: current ? `${current.id}:${today}` : null,
    cacheKey: current ? `home:${athleteProfileKey(current)}:${today}` : null,
    db,
    syncEpoch,
    load,
  });

  const goal = loaded?.goal ?? null;
  const injuries = loaded?.injuries ?? [];

  // Same as the training tab's start: begin (or reopen) today's workout with today's readiness, then open it.
  async function openToday(training: TrainingData) {
    setStarting(true);
    try {
      await beginWorkout(db, training, today);
      bumpDbVersion(db);
      router.push({ pathname: '/workout/[date]', params: { date: today } });
    } catch (e) {
      Alert.alert(tr('无法开始训练'), String(e));
    } finally {
      setStarting(false);
    }
  }

  const shownError = athleteError ?? error;
  return (
    <SafeAreaView style={styles.screen} edges={topEdges}>
      <ScrollView contentContainerStyle={styles.content}>
        {shownError ? <LoadFailed title={tr('首页没加载出来')} error={shownError} onRetry={() => (athleteError ? void reloadAthlete() : reload())} /> : !goal && <Loading />}
        {goal && (
          <View style={styles.goal}>
            <ReachHero
              diagnosis={goal.diagnosis}
              standingReach={current?.standing_reach_cm ?? null}
              name={current?.name ?? ''}
              targetTouchCm={current?.target_touch_cm ?? null}
              onSwitchAthlete={openMe}
              onEditLine={openMe}
            />
            {goal.diagnosis.touch.value == null && current?.is_demo !== 1 && (
              <Card style={{ gap: 12 }}>
                <Text style={text.heading}>{tr('还没有摸高记录')}</Text>
                <Text style={text.muted}>{tr('可以先体验示例运动员：助跑摸高 318 cm，离扣篮线还差 2 cm，诊断和 4 周计划都已填好。')}</Text>
                <View style={styles.emptyActions}>
                  <Button label={tr('测助跑摸高')} accessibilityLabel={tr('测助跑摸高')} onPress={() => openDunkTest('approach')} style={styles.emptyAction} />
                  <Button label={tr('体验示例数据')} accessibilityLabel={tr('体验示例数据')} variant="secondary" onPress={demo.enter} busy={demo.busy} style={styles.emptyAction} />
                </View>
              </Card>
            )}
            <Rise index={1}>
              <DunkSummary diagnosis={goal.diagnosis} />
            </Rise>
            <Rise index={2}>
              <TodayCard training={goal.training} readiness={goal.readiness} injuries={injuries} today={today} starting={starting} onOpen={openToday} />
            </Rise>
            <Rise index={2}>
              <GoalRow due={goal.due} />
            </Rise>
            <Rise index={2}>
              <AttemptsRow summary={goal.attempts} />
            </Rise>
          </View>
        )}

        {current && (
          <MorningInjury
            entries={injuries}
            today={today}
            onPick={async (entry) => {
              try {
                await saveInjury(db, current.id, entry);
                bumpDbVersion(db);
                const next = await listInjuries(db, current.id);
                setLoaded((prev) => (prev ? { ...prev, injuries: next } : prev));
              } catch (e) {
                console.error('Could not save this morning’s injury:', e);
                Alert.alert(tr('保存失败'), String(e));
              }
            }}
          />
        )}

        <Rise index={2} style={{ gap: 12 }}>
          <Text style={text.section}>{tr('训练和测试')}</Text>
          {goal && <DayStateRow state={goal.state} />}
          <View style={styles.list}>
            {MAIN_CATEGORIES.map((c) => (
              <ModuleRow key={c.key} category={c} />
            ))}
            <BodyTestRow />
            <ExerciseLoadRow />
            <PressScale accessibilityLabel={tr('辅助')} accessibilityState={{ expanded: supportOpen }} style={styles.support} onPress={() => {
                nextLayout();
                setSupportOpen((open) => !open);
              }}
            >
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.supportTitle}>{tr('辅助')}</Text>
                <Text style={styles.moduleSub} numberOfLines={1}>
                  {SUPPORT_CATEGORY_LIST.map((c) => c.name).join(' · ')}
                </Text>
              </View>
              <Turn open={supportOpen} turned={90}>
                <Icon name="chevronRight" size={18} color={colors.textMuted} />
              </Turn>
            </PressScale>
            {supportOpen && SUPPORT_CATEGORY_LIST.map((c) => <ModuleRow key={c.key} category={c} />)}
          </View>
        </Rise>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * The morning after training with an injury logged: how is it today? The pain-monitoring model reads this against
 * the morning before (domain/injury.ts). The impact and how it started carry over from the last record of the site.
 */
function MorningInjury({ entries, today, onPick }: { entries: InjuryEntry[]; today: string; onPick: (e: InjuryEntry) => void }) {
  const last = recentInjuries(entries, addDays(today, -1)).at(-1);
  if (!last || last.date !== addDays(today, -1)) return null;
  const morning = entries.find((e) => e.kind === 'morning' && e.date === today && e.site === last.site) ?? null;
  const status = morning ? injuryStatus(entries, today) : null;
  return (
    <Card style={{ gap: 8 }}>
      <ScoreScale
        label={tr('今早{site}几分', { site: siteName(last.site) })}
        value={morning?.pain ?? null}
        onPick={(pain) => onPick({ ...last, date: today, kind: 'morning', pain })}
        hint={tr(PAIN_HINT)}
        warnAbove={PAIN_LIMIT}
      />
      {status?.reasons.map((r) => (
        <Text key={r} style={[text.muted, (status.light === 'red' || status.light === 'stop') && { color: colors.warn }]}>
          {r}
        </Text>
      ))}
      {status?.light === 'green' && <Text style={text.muted}>{tr('没有红灯，照常练。')}</Text>}
    </Card>
  );
}

/**
 * 今天练什么: today's session as the training tab shows it (readiness and knee adjustments included), with the way
 * into it; on a rest day the next session; without a plan the way to pick one.
 */
function TodayCard({
  training,
  readiness,
  injuries,
  today,
  starting,
  onOpen,
}: {
  training: TrainingData | null;
  readiness: DayReadiness;
  injuries: InjuryEntry[];
  today: ISODate;
  starting: boolean;
  onOpen: (training: TrainingData) => void;
}) {
  if (!training) {
    return (
      <Card style={{ gap: 12 }}>
        <Text style={text.muted}>{tr('今日训练')}</Text>
        <Text style={text.heading}>{tr('还没有训练计划')}</Text>
        <Button label={tr('选择训练计划')} accessibilityLabel={tr('选择训练计划')} onPress={() => router.push('/plan/new')} />
      </Card>
    );
  }

  const { template, plan, workouts } = training;
  const planned = planDay(template, plan, today);
  if (!planned) {
    const next = nextSession(template, plan, addDays(today, 1));
    return (
      <Card style={{ gap: 4 }}>
        <Text style={text.muted}>{tr('今日训练')}</Text>
        <Text style={text.heading}>{planFinished(template, plan, today) ? tr('计划已完成') : tr('休息日')}</Text>
        {next && <Text style={text.muted}>{tr('下次：{date} · {code} {name}', { date: shortDate(next.date), code: next.session.code, name: next.session.name })}</Text>}
      </Card>
    );
  }

  const workout = workouts.find((w) => w.date === today);
  const injury = injuryStatus(injuries, today);
  const shown = sessionFor(planned, workout, readiness.readiness, injury?.light);
  const label = workout?.finishedAt ? tr('查看训练记录') : workout ? tr('继续训练') : tr('开始今日训练');
  return (
    <Card style={{ gap: 12 }}>
      <View style={styles.todayHead}>
        <Text style={text.muted}>{tr('今日训练')}</Text>
        {workout?.finishedAt ? <Text style={[styles.tag, { color: colors.good }]}>{tr('已完成')}</Text> : workout ? <Text style={[styles.tag, { color: colors.warn }]}>{tr('进行中')}</Text> : null}
      </View>
      <View style={{ gap: 2 }}>
        <Text style={text.heading}>
          {planned.session.code} · {planned.session.name}
        </Text>
        <Text style={text.muted}>{shown.session.items.map((p) => p.name).join(' · ')}</Text>
      </View>
      <AdjustmentNote
        adjustments={shown.adjustments}
        reason={workout ? workout.reason : readiness.signals.join(tr('；')) || null}
        dropPct={workout ? workout.cmjDrop : readiness.dropPct}
        injuryReasons={injury?.reasons}
      />
      {planned.goal === 'test' ? (
        // The test day's own actions (touch test, dunk attempts) live on the training tab.
        <Button label={tr('打开训练页')} accessibilityLabel={tr('打开训练页')} onPress={() => router.push('/train')} />
      ) : (
        <Button label={label} accessibilityLabel={label} variant={workout?.finishedAt ? 'secondary' : 'primary'} busy={starting} onPress={() => onOpen(training)} />
      )}
    </Card>
  );
}

type GoalText = { title: string; lines: string[] };

/** The goal date: the countdown, when the touch trend reaches the line, and what that does to training. Set in 我的. */
function GoalRow({ due }: { due: GoalText }) {
  return (
    <PressScale accessibilityLabel={tr('目标日')} style={styles.module} onPress={() => router.push('/me')}>
      <View style={[styles.tile, { backgroundColor: colors.surfaceRaised }]}>
        <Icon name="plan" size={22} color={colors.accent} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.moduleTitle}>{due.title}</Text>
        {due.lines.map((l) => (
          <Text key={l} style={styles.moduleSub}>
            {l}
          </Text>
        ))}
      </View>
      <Icon name="chevronRight" size={18} color={colors.textMuted} />
    </PressScale>
  );
}

/** The real result: recent dunk attempts, and the way into logging them. */
function AttemptsRow({ summary: s }: { summary: AttemptSummary | null }) {
  return (
    <PressScale accessibilityLabel={tr('扣篮尝试')} style={styles.module} onPress={() => router.push('/attempts')}>
      <View style={[styles.tile, { backgroundColor: colors.surfaceRaised }]}>
        <Icon name="jump" size={22} color={colors.rim} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.moduleTitle}>{tr('扣篮尝试')}</Text>
        <Text style={styles.moduleSub} numberOfLines={1}>
          {s ? tr('{rimCm} cm {BALL_NAME}：最近 {total} 次扣进 {made} 次', { rimCm: s.rimCm, BALL_NAME: BALL_NAME[s.ball], total: s.total, made: s.made }) : tr('去篮下试扣，每试一次点一下')}
        </Text>
      </View>
      <Icon name="chevronRight" size={18} color={colors.textMuted} />
    </PressScale>
  );
}

/** A module that is not a metric category: the body-test log and the per-exercise load curves. */
function ExtraRow({ href, title, subtitle, icon, color, tile }: { href: Href; title: string; subtitle: string; icon: IconName; color: string; tile: string }) {
  return (
    <Link href={href} asChild>
      <PressScale accessibilityLabel={title}>
        <View style={styles.module}>
          <View style={[styles.tile, { backgroundColor: tile }]}>
            <Icon name={icon} size={22} color={color} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.moduleTitle}>{title}</Text>
            <Text style={styles.moduleSub} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>
          <Icon name="chevronRight" size={18} color={colors.textMuted} />
        </View>
      </PressScale>
    </Link>
  );
}

/** 体测数据记录: hand-typed 1RM, force-plate and Keiser numbers, plotted against each other. */
function BodyTestRow() {
  return (
    <ExtraRow
      href="/bodytest"
      title={tr('体测数据记录')}
      subtitle={tr('1RM · 测力台 · Keiser，按天手录，画多指标曲线')}
      icon="trend"
      color={colors.accent}
      tile={colors.accentTile}
    />
  );
}

/** 动作负荷: one exercise's weight, reps and sets across days, from the sets logged in the workouts. */
function ExerciseLoadRow() {
  return (
    <ExtraRow
      href="/exerciseLoad"
      title={tr('动作负荷')}
      subtitle={tr('每个动作的负重、次数和组数，选区间画三条曲线')}
      icon="vbt"
      color={colors.rim}
      tile="#F8E3D8"
    />
  );
}

function ModuleRow({ category: c }: { category: CategoryDef }) {
  const href = c.href as Href | null;
  const row = (
    <View style={[styles.module, !href && styles.moduleDisabled]}>
      <View style={[styles.tile, { backgroundColor: c.tile }]}>
        <Icon name={c.icon} size={22} color={c.color} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.moduleTitle}>{c.name}</Text>
        <Text style={styles.moduleSub} numberOfLines={1}>
          {c.subtitle}
        </Text>
      </View>
      {href ? <Icon name="chevronRight" size={18} color={colors.textMuted} /> : <Text style={styles.moduleSub}>{tr('即将上线')}</Text>}
    </View>
  );
  return href ? (
    <Link href={href} asChild>
      <PressScale accessibilityLabel={c.name}>{row}</PressScale>
    </Link>
  ) : (
    <View accessibilityState={{ disabled: true }}>{row}</View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: 20, paddingTop: 12, gap: 24 },
  goal: { gap: 12 },
  emptyActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  emptyAction: { flexGrow: 1, minWidth: 132 },
  todayHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tag: { fontSize: 12, fontWeight: '700' },
  list: { gap: 10 },
  module: { backgroundColor: colors.surface, borderRadius: radius.row, minHeight: 68, paddingHorizontal: 14, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 14 },
  moduleDisabled: { opacity: 0.5 },
  tile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  moduleTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  moduleSub: { color: colors.textMuted, fontSize: 12 },
  support: { minHeight: 52, paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.row, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 14 },
  supportTitle: { color: colors.textMuted, fontSize: 14, fontWeight: '700' },
});
