import type { SQLiteDatabase } from 'expo-sqlite';

import { withWriteTx } from './lock';

/**
 * 笔记: what the athlete writes to remember about an exercise — a cue, a niggle, a setup. One note per exercise code
 * per athlete, and it belongs to the exercise rather than to a day, so the workout screen, 自排课 and 选今天的训练项 all
 * read the same line and it is there again whenever the exercise comes round.
 */
export async function listExerciseNotes(db: SQLiteDatabase, athleteId: number): Promise<Record<string, string>> {
  const rows = await db.getAllAsync<{ code: string; note: string }>('SELECT code, note FROM exercise_note WHERE athlete_id = ?', athleteId);
  return Object.fromEntries(rows.map((r) => [r.code, r.note]).filter(([, note]) => note.trim() !== ''));
}

/** Writes the note of one exercise; an empty note clears it, so the line goes back to asking for one. */
export async function setExerciseNote(db: SQLiteDatabase, athleteId: number, code: string, note: string): Promise<void> {
  const text = note.trim();
  await withWriteTx(db, async () => {
    if (text === '') {
      await db.runAsync('DELETE FROM exercise_note WHERE athlete_id = ? AND code = ?', athleteId, code);
      return;
    }
    await db.runAsync(
      `INSERT INTO exercise_note (athlete_id, code, note) VALUES (?, ?, ?)
       ON CONFLICT(athlete_id, code) DO UPDATE SET note = excluded.note, created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
      athleteId,
      code,
      text,
    );
  });
}
