import { FATIGUE_DROP } from './assess';
import { TAPER_DAYS } from './goal';
import type { InjuryStatus } from './injury';
import { DELOAD_STREAK, type DayReadiness } from './readiness';
import { STATUS_TEXT, type RecoveryStatus } from './recovery';

import { decimal, tr } from '@/i18n';

/**
 * What to watch in today's session, worked out from the numbers the app already has: the readiness test, last night's
 * sleep, the week's load against what the athlete is used to, the injury log, whether this week is a deload week and
 * how close the goal date is. It only reads: the cuts themselves are made by domain/plan.ts and domain/injury.ts.
 */

export type AdviceLevel = 'good' | 'info' | 'warn';
export type AdviceItem = { level: AdviceLevel; text: string };

export type AdviceInput = {
  readiness: DayReadiness & { streak?: number };
  injury: InjuryStatus | null;
  /** The load lines the training tab shows: `loadNote` of the session and jump loads. */
  loads: { text: string; high: boolean }[];
  /** This week was marked a deload week by the athlete. */
  deloadWeek: boolean;
  /** Days until the dunk goal date; null without one. */
  daysToGoal: number | null;
};

export function sessionAdvice(input: AdviceInput): AdviceItem[] {
  const items: AdviceItem[] = [];
  const { readiness, injury, loads, deloadWeek, daysToGoal } = input;
  const recovery = readiness.recovery;

  if (deloadWeek) {
    items.push({ level: 'info', text: tr('本周是减载周：组数约 −40%，RPE −1.5，取消最大强度，把复测留到周末。') });
  } else if ((readiness.streak ?? 0) >= DELOAD_STREAK) {
    items.push({ level: 'warn', text: tr('最近 {streak} 次测量都有疲劳信号：这周考虑按减载周练。', { streak: readiness.streak }) });
  }

  if (readiness.readiness === 'fatigued') {
    items.push({ level: 'warn', text: tr('今天按疲劳处理：总量减约 30%，取消最大强度练习。') });
  } else if (readiness.readiness === 'ready') {
    items.push({ level: 'good', text: tr('准备度正常，按计划练。') });
  } else {
    items.push({ level: 'info', text: tr('CMJ 基线还不够（至少 3 天），先照计划练，练前测一次 CMJ。') });
  }

  if (readiness.today != null && readiness.dropPct > 0) {
    items.push({
      level: readiness.dropPct > FATIGUE_DROP ? 'warn' : 'info',
      text: tr('今天 CMJ 比近期均值低 {pct}%（超过 {FATIGUE_DROP}% 算疲劳）。', { pct: decimal(readiness.dropPct * 100, 1), FATIGUE_DROP: FATIGUE_DROP * 100 }),
    });
  }

  for (const w of recovery.warnings) items.push({ level: recovery.status === 'poor' ? 'warn' : 'info', text: w });
  if (recovery.status === 'unknown') items.push({ level: 'info', text: tr('昨晚睡眠还没记：记一次，睡眠时长的判断会更准。') });

  for (const line of loads) items.push({ level: line.high ? 'warn' : 'info', text: line.text });

  if (injury) {
    for (const r of injury.reasons) items.push({ level: injury.light === 'green' || injury.light === 'yellow' ? 'info' : 'warn', text: r });
  }

  if (daysToGoal != null && daysToGoal > 0 && daysToGoal <= TAPER_DAYS) {
    items.push({ level: 'info', text: tr('离目标日还有 {days} 天：赛前减量期，量减半、强度不变。', { days: daysToGoal }) });
  }

  return items;
}

/** The status line for today's recovery, so a screen can show it without reading the whole recovery log. */
export function recoveryLine(status: RecoveryStatus): string {
  return STATUS_TEXT[status].label;
}
