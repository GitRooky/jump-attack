import type { SQLiteDatabase } from 'expo-sqlite';

import type { ISODate } from '@/domain/dates';
import type { Prescription } from '@/domain/plan';
import type { SessionDef } from '@/domain/sessionPlan';

import { safeJsonArray } from './json';
import { withWriteTx } from './lock';

/** One session the athlete arranged for a day (see domain/sessionPlan.ts); a day's rows replace the plan's session. */
export type DaySessionRow = SessionDef & { id: number; date: ISODate; position: number };

/** One of the athlete's own templates: a session's content kept to use on any day. */
export type SessionTemplateRow = { id: number; name: string; focus: string; items: Prescription[] };

type DayRow = { id: number; date: string; position: number; name: string; focus: string; items: string; rpe: number | null; minutes: number | null };
type TemplateRow = { id: number; name: string; focus: string; items: string };

/** A cell that isn't a list of exercises is no list at all, so the session opens empty rather than not at all. */
function parseItems(raw: string | null | undefined, table: string, id: number): Prescription[] {
  return safeJsonArray<Prescription>(raw, table, id, 'items')
    .filter((p) => p && typeof p.code === 'string' && typeof p.sets === 'number' && typeof p.reps === 'number')
    .map(({ session: _s, ...p }) => p);
}

const toDay = (r: DayRow): DaySessionRow => ({
  id: r.id,
  date: r.date,
  position: r.position,
  name: r.name,
  focus: r.focus ?? '',
  items: parseItems(r.items, 'day_session', r.id),
  rpe: r.rpe ?? null,
  minutes: r.minutes ?? null,
});

/** The sessions the athlete arranged for one day, in the order they were added, each with its own load. */
export async function listDaySessions(db: SQLiteDatabase, athleteId: number, date: ISODate): Promise<DaySessionRow[]> {
  const rows = await db.getAllAsync<DayRow>(
    'SELECT id, date, position, name, focus, items, rpe, minutes FROM day_session WHERE athlete_id = ? AND date = ? ORDER BY position, id',
    athleteId,
    date,
  );
  return rows.map(toDay);
}

/** The days with sessions of their own between two dates (inclusive), by date. */
export async function listDaySessionDates(db: SQLiteDatabase, athleteId: number, from: ISODate, to: ISODate): Promise<Set<ISODate>> {
  const rows = await db.getAllAsync<{ date: string }>(
    'SELECT DISTINCT date FROM day_session WHERE athlete_id = ? AND date >= ? AND date <= ?',
    athleteId,
    from,
    to,
  );
  return new Set(rows.map((r) => r.date));
}

/**
 * Adds a session to a day, or replaces one already there. Returns its id. `rpe` and `minutes` are the session's own
 * load (domain/load.ts): given, they are written; left out, whatever the row already carries stays.
 */
export async function saveDaySession(
  db: SQLiteDatabase,
  athleteId: number,
  date: ISODate,
  session: { id?: number; name: string; focus: string; items: Prescription[]; rpe?: number | null; minutes?: number | null },
): Promise<number> {
  return withWriteTx(db, async () => {
    const items = JSON.stringify(session.items.map(({ session: _s, ...p }) => p));
    const hasLoad = session.rpe !== undefined || session.minutes !== undefined;
    if (session.id != null) {
      if (hasLoad) {
        await db.runAsync(
          'UPDATE day_session SET name = ?, focus = ?, items = ?, rpe = ?, minutes = ? WHERE id = ? AND athlete_id = ?',
          session.name,
          session.focus,
          items,
          session.rpe ?? null,
          session.minutes ?? null,
          session.id,
          athleteId,
        );
      } else {
        await db.runAsync('UPDATE day_session SET name = ?, focus = ?, items = ? WHERE id = ? AND athlete_id = ?', session.name, session.focus, items, session.id, athleteId);
      }
      return session.id;
    }
    const last = await db.getFirstAsync<{ n: number | null }>('SELECT MAX(position) AS n FROM day_session WHERE athlete_id = ? AND date = ?', athleteId, date);
    const r = await db.runAsync(
      'INSERT INTO day_session (athlete_id, date, position, name, focus, items, rpe, minutes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      athleteId,
      date,
      (last?.n ?? -1) + 1,
      session.name,
      session.focus,
      items,
      session.rpe ?? null,
      session.minutes ?? null,
    );
    return r.lastInsertRowId;
  });
}

export async function deleteDaySession(db: SQLiteDatabase, athleteId: number, id: number): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync('DELETE FROM day_session WHERE id = ? AND athlete_id = ?', id, athleteId);
  });
}

/** Drops every session the athlete arranged for a day: the day goes back to the plan's own session. */
export async function clearDaySessions(db: SQLiteDatabase, athleteId: number, date: ISODate): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync('DELETE FROM day_session WHERE athlete_id = ? AND date = ?', athleteId, date);
  });
}

/** The athlete's own templates, newest first. */
export async function listSessionTemplates(db: SQLiteDatabase, athleteId: number): Promise<SessionTemplateRow[]> {
  const rows = await db.getAllAsync<TemplateRow>(
    'SELECT id, name, focus, items FROM session_template WHERE athlete_id = ? ORDER BY id DESC',
    athleteId,
  );
  return rows.map((r) => ({ id: r.id, name: r.name, focus: r.focus ?? '', items: parseItems(r.items, 'session_template', r.id) }));
}

/** Saves a session as a template; a template of the same name is replaced, so saving twice doesn't pile copies up. */
export async function saveSessionTemplate(
  db: SQLiteDatabase,
  athleteId: number,
  template: { name: string; focus: string; items: Prescription[] },
): Promise<number> {
  return withWriteTx(db, async () => {
    const items = JSON.stringify(template.items.map(({ session: _s, ...p }) => p));
    const same = await db.getFirstAsync<{ id: number }>('SELECT id FROM session_template WHERE athlete_id = ? AND name = ? ORDER BY id DESC', athleteId, template.name);
    if (same) {
      await db.runAsync('UPDATE session_template SET focus = ?, items = ? WHERE id = ?', template.focus, items, same.id);
      return same.id;
    }
    const r = await db.runAsync(
      'INSERT INTO session_template (athlete_id, name, focus, items) VALUES (?, ?, ?, ?)',
      athleteId,
      template.name,
      template.focus,
      items,
    );
    return r.lastInsertRowId;
  });
}

export async function deleteSessionTemplate(db: SQLiteDatabase, athleteId: number, id: number): Promise<void> {
  await withWriteTx(db, async () => {
    await db.runAsync('DELETE FROM session_template WHERE id = ? AND athlete_id = ?', id, athleteId);
  });
}
