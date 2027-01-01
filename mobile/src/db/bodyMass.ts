import type { SQLiteDatabase } from 'expo-sqlite';

import { toISODate, type ISODate } from '@/domain/dates';
import { BODY_MASS, HEIGHT } from '@/domain/metrics';

import { withWriteTx } from './lock';

/** A weigh-in (or a height reading) is one test session a day, like the recovery values, so it has a trend. */
const daySessionId = (athleteId: number, code: string, date: ISODate) => `day-${athleteId}-${code}-${date}`;

function middayIso(date: ISODate): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, 12).toISOString();
}

/** Every reading of one body metric (weight or height), oldest first. */
async function listBodyMetric(db: SQLiteDatabase, athleteId: number, code: string): Promise<{ date: ISODate; value: number }[]> {
  const rows = await db.getAllAsync<{ started_at: string; value: number }>(
    'SELECT s.started_at, t.value FROM test_session s JOIN trial t ON t.session_id = s.id WHERE s.athlete_id = ? AND s.metric_code = ? ORDER BY s.started_at',
    athleteId,
    code,
  );
  return rows.map((r) => ({ date: toISODate(new Date(r.started_at)), value: r.value }));
}

/** Records one reading of a body metric for the day, replacing an earlier one that day. */
async function recordBodyMetric(db: SQLiteDatabase, athleteId: number, code: string, value: number, date: ISODate): Promise<void> {
  const id = daySessionId(athleteId, code, date);
  await withWriteTx(db, async () => {
    await db.runAsync('DELETE FROM test_session WHERE id = ?', id);
    await db.runAsync('INSERT INTO test_session (id, athlete_id, metric_code, started_at) VALUES (?, ?, ?, ?)', id, athleteId, code, middayIso(date));
    await db.runAsync('INSERT INTO trial (session_id, value, detail) VALUES (?, ?, ?)', id, value, JSON.stringify({ source: 'manual' }));
  });
}

/** Every weigh-in, oldest first. */
export async function listBodyMass(db: SQLiteDatabase, athleteId: number): Promise<{ date: ISODate; kg: number }[]> {
  return (await listBodyMetric(db, athleteId, BODY_MASS.code)).map((r) => ({ date: r.date, kg: r.value }));
}

/** Records the day's weigh-in, replacing an earlier one that day. */
export async function recordBodyMass(db: SQLiteDatabase, athleteId: number, kg: number, date: ISODate): Promise<void> {
  await recordBodyMetric(db, athleteId, BODY_MASS.code, kg, date);
}

/** Every height reading, oldest first. */
export async function listBodyHeight(db: SQLiteDatabase, athleteId: number): Promise<{ date: ISODate; cm: number }[]> {
  return (await listBodyMetric(db, athleteId, HEIGHT.code)).map((r) => ({ date: r.date, cm: r.value }));
}

/** Records the day's height, replacing an earlier one that day. */
export async function recordBodyHeight(db: SQLiteDatabase, athleteId: number, cm: number, date: ISODate): Promise<void> {
  await recordBodyMetric(db, athleteId, HEIGHT.code, cm, date);
}
