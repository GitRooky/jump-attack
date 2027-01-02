import type { ISODate } from './dates';
import { DEFAULT_JUMP_LEVEL, type InjuryStatus, type JumpLevel } from './injury';
import type { DailyLoad, LoadKey } from './load';
import type { DayReadiness } from './readiness';
import type { Reach } from './reach';
import { STATUS_TEXT, type RecoveryStatus } from './recovery';
import { runRules, type RuleFacts, type RuleId, type RuleItem, type RuleLevel } from './rules';

/**
 * What to watch in today's session, worked out from the numbers the app already has. The rules themselves — the
 * conditions, the cuts and the sources they come from — are the library in `domain/rules.ts`; this file only gathers
 * what the Train tab has into one plain `RuleFacts`. It reads nothing itself and stores nothing: the cuts are made by
 * domain/plan.ts and domain/injury.ts, and the same synced data gives the same advice on every device.
 */

export type AdviceLevel = RuleLevel;
export type AdviceItem = RuleItem;

export type AdviceInput = {
  /** Today, so the rules count their windows back from the same day the screen shows. */
  today: ISODate;
  readiness: DayReadiness & { streak?: number };
  injury: InjuryStatus | null;
  /** The daily loads the app keeps (state/load.ts): session RPE × minutes, and jump contacts for the knees. */
  loads: { key: LoadKey; name: string; entries: DailyLoad[] }[];
  /** This week was marked a deload week by the athlete. */
  deloadWeek: boolean;
  /** Days until the dunk goal date; null without one. */
  daysToGoal: number | null;
  /** Today's session as it will be trained, after the readiness and injury cuts; null on a rest day. */
  plan?: { contacts: number; depthJump: boolean } | null;
  /** 训练水平 (athlete.jump_level): which row of the ground-contact guide the day's contacts are read against. */
  jumpLevel?: JumpLevel;
  /** Back-squat 1RM ÷ body mass (the diagnosis' `squat_ratio`), null without both numbers. */
  squatRatio?: number | null;
  bodyMassKg?: number | null;
  /** Every session of the plan that has a touch-height record (domain/reach.ts). */
  reach?: { date: ISODate; reach: Reach | null }[];
};

/** The plain facts the rules read; whatever `AdviceInput` leaves out is simply unknown here. */
export function toFacts(input: AdviceInput): RuleFacts {
  return {
    today: input.today,
    readiness: input.readiness,
    injury: input.injury,
    loads: input.loads,
    deloadWeek: input.deloadWeek,
    daysToGoal: input.daysToGoal,
    plan: input.plan ?? null,
    jumpLevel: input.jumpLevel ?? DEFAULT_JUMP_LEVEL,
    squatRatio: input.squatRatio ?? null,
    bodyMassKg: input.bodyMassKg ?? null,
    reach: input.reach ?? [],
  };
}

/** Today's advice: every rule that fires, warnings first. */
export function sessionAdvice(input: AdviceInput): AdviceItem[] {
  return runRules(toFacts(input));
}

/** The status line for today's recovery, so a screen can show it without reading the whole recovery log. */
export function recoveryLine(status: RecoveryStatus): string {
  return STATUS_TEXT[status].label;
}

export type { RuleId };
