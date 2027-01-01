import type { SQLiteDatabase } from 'expo-sqlite';

import type { BodyTestRow, CustomMetric } from '@/domain/bodyTests';
import type { ISODate } from '@/domain/dates';

import { withWriteTx } from './lock';

/** Every body-test number on file for one athlete, oldest day first. */
export async function listBodyTestRows(db: SQLiteDatabase, athleteId: number): Promise<BodyTestRow[]> {
  const rows = await db.getAllAsync<{ date: string; metric: string; value: number }>(
    'SELECT date, metric, value FROM body_test WHERE athlete_id = ? ORDER BY date, metric',
    athleteId,
  );
  return rows.map((r) => ({ date: r.date, metric: r.metric, value: r.value }));
}

/**
 * Saves one day's numbers: a value replaces what was there, a null clears that metric for the day (so a cleared
 * input leaves no row behind). All of it lands in one transaction.
 */
export async function saveBodyTestDay(db: SQLiteDatabase, athleteId: number, date: ISODate, values: Record<string, number | null>): Promise<void> {
  const entries = Object.entries(values);
  if (entries.length === 0) return;
  await withWriteTx(db, async () => {
    for (const [metric, value] of entries) {
      if (value == null) {
        await db.runAsync('DELETE FROM body_test WHERE athlete_id = ? AND date = ? AND metric = ?', athleteId, date, metric);
        continue;
      }
      await db.runAsync(
        `INSERT INTO body_test (athlete_id, date, metric, value) VALUES (?, ?, ?, ?)
         ON CONFLICT (athlete_id, date, metric) DO UPDATE SET value = excluded.value`,
        athleteId,
        date,
        metric,
        value,
      );
    }
  });
}

/** The athlete's own metrics, oldest first. */
export async function listCustomMetrics(db: SQLiteDatabase, athleteId: number): Promise<CustomMetric[]> {
  const rows = await db.getAllAsync<{ id: number; name: string; unit: string; decimals: number; lower_is_better: number }>(
    'SELECT id, name, unit, decimals, lower_is_better FROM body_test_metric WHERE athlete_id = ? ORDER BY id',
    athleteId,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, unit: r.unit, decimals: r.decimals, lowerIsBetter: r.lower_is_better === 1 }));
}

/** Adds a custom metric and returns it with the id the database gave it. */
export async function addCustomMetric(
  db: SQLiteDatabase,
  athleteId: number,
  m: { name: string; unit: string; decimals: number; lowerIsBetter: boolean },
): Promise<CustomMetric> {
  return withWriteTx(db, async () => {
    const r = await db.runAsync(
      'INSERT INTO body_test_metric (athlete_id, name, unit, decimals, lower_is_better) VALUES (?, ?, ?, ?, ?)',
      athleteId,
      m.name.trim(),
      m.unit.trim(),
      m.decimals,
      m.lowerIsBetter ? 1 : 0,
    );
    return { id: r.lastInsertRowId, name: m.name.trim(), unit: m.unit.trim(), decimals: m.decimals, lowerIsBetter: m.lowerIsBetter };
  });
}

/** Removes a custom metric and every number recorded against it. */
export async function deleteCustomMetric(db: SQLiteDatabase, athleteId: number, id: number): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync('DELETE FROM body_test WHERE athlete_id = ? AND metric = ?', athleteId, `custom:${id}`);
    await db.runAsync('DELETE FROM body_test_metric WHERE athlete_id = ? AND id = ?', athleteId, id);
  });
}
