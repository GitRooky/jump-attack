import type { SQLiteDatabase } from 'expo-sqlite';

import { addDays, toISODate, type ISODate } from '@/domain/dates';
import type { InjuryEntry, InjuryImpact, InjuryKind, InjuryOnset, InjurySite } from '@/domain/injury';
import { METRICS } from '@/domain/metrics';

import { withWriteTx } from './lock';

const JUMP_CODES = METRICS.filter((m) => m.category === 'jump').map((m) => m.code);

type InjuryRow = { date: string; kind: InjuryKind; site: InjurySite; pain: number; impact: number; onset: InjuryOnset };

/** Every injury record, oldest first. */
export async function listInjuries(db: SQLiteDatabase, athleteId: number): Promise<InjuryEntry[]> {
  const rows = await db.getAllAsync<InjuryRow>('SELECT date, kind, site, pain, impact, onset FROM injury WHERE athlete_id = ? ORDER BY date, kind DESC', athleteId);
  return rows.map((r) => ({ ...r, impact: r.impact as InjuryImpact }));
}

/** Records a site's score for a day; tapping the same site, day and kind again replaces it. */
export async function saveInjury(db: SQLiteDatabase, athleteId: number, e: InjuryEntry): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync(
      `INSERT INTO injury (athlete_id, date, kind, site, pain, impact, onset) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (athlete_id, date, kind, site) DO UPDATE SET pain = excluded.pain, impact = excluded.impact, onset = excluded.onset`,
      athleteId,
      e.date,
      e.kind,
      e.site,
      e.pain,
      e.impact,
      e.onset,
    );
  });
}

/** Removes one record — a site's score for a day and a kind — so it stops counting for the advice and the trend. */
export async function deleteInjury(db: SQLiteDatabase, athleteId: number, e: Pick<InjuryEntry, 'date' | 'kind' | 'site'>): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync('DELETE FROM injury WHERE athlete_id = ? AND date = ? AND kind = ? AND site = ?', athleteId, e.date, e.kind, e.site);
  });
}

/**
 * Attempts at jump tests on a local day, one ground contact each: test days count towards the jump volume too.
 * Queries only a ±1 day UTC window around `date` (covering UTC-12..UTC+14) so the composite index on
 * `test_session(athlete_id, metric_code, started_at)` avoids scanning multi-year history.
 */
export async function listTestJumps(db: SQLiteDatabase, athleteId: number, date: ISODate): Promise<number> {
  const startUtc = `${addDays(date, -1)}T00:00:00.000Z`;
  const endUtc = `${addDays(date, 2)}T00:00:00.000Z`;
  const rows = await db.getAllAsync<{ started_at: string; n: number }>(
    `SELECT s.started_at, COUNT(t.id) AS n
     FROM test_session s JOIN trial t ON t.session_id = s.id
     WHERE s.athlete_id = ?
       AND s.metric_code IN (${JUMP_CODES.map(() => '?').join(', ')})
       AND s.started_at >= ? AND s.started_at < ?
     GROUP BY s.id`,
    athleteId,
    ...JUMP_CODES,
    startUtc,
    endUtc,
  );
  let total = 0;
  for (const r of rows) {
    if (toISODate(new Date(r.started_at)) === date) total += r.n;
  }
  return total;
}
