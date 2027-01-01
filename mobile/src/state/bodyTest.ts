import type { SQLiteDatabase } from 'expo-sqlite';

import { listBodyTestRows, listCustomMetrics } from '@/db/bodyTest';
import type { BodyTestRow, CustomMetric } from '@/domain/bodyTests';

/** Everything the 体测记录 screens read: the numbers on file and the athlete's own metrics. */
export type BodyTestData = { rows: BodyTestRow[]; custom: CustomMetric[] };

export async function loadBodyTest(db: SQLiteDatabase, athleteId: number): Promise<BodyTestData> {
  const [rows, custom] = await Promise.all([listBodyTestRows(db, athleteId), listCustomMetrics(db, athleteId)]);
  return { rows, custom };
}
