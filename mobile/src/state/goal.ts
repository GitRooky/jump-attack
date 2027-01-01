import type { SQLiteDatabase } from 'expo-sqlite';

import { listSessionResults, type Athlete } from '@/db/repo';
import { toISODate, type ISODate } from '@/domain/dates';
import type { DunkDiagnosis } from '@/domain/dunk';
import { forecastLine, goalSummary } from '@/domain/goal';
import { goalLine } from '@/domain/goalLine';
import { APPROACH_TOUCH } from '@/domain/metrics';

/** The home screen's goal row: the countdown to the goal date and when the run-up touch trend reaches the goal line. */
export async function loadGoalSummary(db: SQLiteDatabase, athlete: Athlete, diagnosis: DunkDiagnosis, today: ISODate) {
  const touches = (await listSessionResults(db, athlete.id, APPROACH_TOUCH.code)).map((r) => ({ date: toISODate(new Date(r.started_at)), value: r.best }));
  // The line is the athlete's target when they set one, else the dunk line (domain/goalLine.ts).
  const goal = goalLine(athlete.target_touch_cm ?? null, diagnosis.line);
  return goalSummary({
    goalDate: athlete.goal_date ?? null,
    today,
    forecast: forecastLine(touches, goal.line, today),
    strengthLimited: diagnosis.limiter === 'strength',
    lineSource: goal.source,
  });
}
