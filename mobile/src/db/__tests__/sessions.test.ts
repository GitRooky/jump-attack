import { exportBackup } from '../backup';
import { migrate } from '../migrations';
import { createAthlete } from '../repo';
import { clearDaySessions, deleteDaySession, deleteSessionTemplate, listDaySessionDates, listDaySessions, listSessionTemplates, saveDaySession, saveSessionTemplate } from '../sessions';
import { openMemoryDb } from '../testing/memoryDb';
import type { Prescription } from '@/domain/plan';

async function setup() {
  const db = openMemoryDb();
  await migrate(db);
  return db;
}

const item = (code: string, group: string, sets = 4): Prescription => ({ code, name: code, kind: 'strength', sets, reps: 5, group });

const strength = { name: '力量', focus: '下肢', items: [item('squat', 'A'), item('rdl', 'A'), item('cmj', 'B', 3)] };
const track = { name: '田径', focus: '起跳', items: [item('approach', 'A', 6)] };

describe('a day’s own sessions', () => {
  it('keeps several sessions on one day, in the order they were added', async () => {
    const db = await setup();
    await saveDaySession(db, 1, '2026-12-21', strength);
    await saveDaySession(db, 1, '2026-12-21', track);
    await saveDaySession(db, 1, '2026-12-22', { name: '恢复', focus: '', items: [item('mobility', 'A')] });

    const day = await listDaySessions(db, 1, '2026-12-21');
    expect(day.map((s) => s.name)).toEqual(['力量', '田径']);
    expect(day.map((s) => s.position)).toEqual([0, 1]);
    expect(day[0].items.map((p) => p.group)).toEqual(['A', 'A', 'B']);
    expect(await listDaySessions(db, 1, '2026-12-22')).toHaveLength(1);
    expect(await listDaySessionDates(db, 1, '2026-12-20', '2026-12-26')).toEqual(new Set(['2026-12-21', '2026-12-22']));
  });

  it('edits and deletes one session without touching the others', async () => {
    const db = await setup();
    const first = await saveDaySession(db, 1, '2026-12-21', strength);
    const second = await saveDaySession(db, 1, '2026-12-21', track);

    await saveDaySession(db, 1, '2026-12-21', { ...strength, id: first, name: '力量 2', items: [item('squat', 'A', 5)] });
    expect((await listDaySessions(db, 1, '2026-12-21')).map((s) => s.name)).toEqual(['力量 2', '田径']);

    await deleteDaySession(db, 1, second);
    const day = await listDaySessions(db, 1, '2026-12-21');
    expect(day.map((s) => s.name)).toEqual(['力量 2']);
    expect(day[0].items[0].sets).toBe(5);
  });

  it('drops the whole day back to the plan, and keeps each athlete’s own days apart', async () => {
    const db = await setup();
    const other = await createAthlete(db, '队友');
    await saveDaySession(db, 1, '2026-12-21', strength);
    await saveDaySession(db, 1, '2026-12-21', track);
    await saveDaySession(db, other, '2026-12-21', strength);

    await clearDaySessions(db, 1, '2026-12-21');
    expect(await listDaySessions(db, 1, '2026-12-21')).toEqual([]);
    expect(await listDaySessions(db, other, '2026-12-21')).toHaveLength(1);
  });

  it('reads an unreadable cell as an empty session rather than failing the screen', async () => {
    const db = await setup();
    const id = await saveDaySession(db, 1, '2026-12-21', strength);
    await db.runAsync('UPDATE day_session SET items = ? WHERE id = ?', '{"not":"a list"}', id);
    expect((await listDaySessions(db, 1, '2026-12-21'))[0].items).toEqual([]);
  });
});

describe('my templates', () => {
  it('saves a session as a template, replaces one of the same name, and deletes it', async () => {
    const db = await setup();
    const id = await saveSessionTemplate(db, 1, strength);
    await saveSessionTemplate(db, 1, track);
    expect((await listSessionTemplates(db, 1)).map((t) => t.name)).toEqual(['田径', '力量']);

    // Saving 「力量」 again replaces it instead of piling up a second copy.
    await saveSessionTemplate(db, 1, { ...strength, items: [item('squat', 'A', 6)] });
    const after = await listSessionTemplates(db, 1);
    expect(after.map((t) => t.name)).toEqual(['田径', '力量']);
    expect(after.find((t) => t.name === '力量')?.items[0].sets).toBe(6);

    await deleteSessionTemplate(db, 1, id);
    expect((await listSessionTemplates(db, 1)).map((t) => t.name)).toEqual(['田径']);
  });

  it('keeps one athlete’s templates out of another’s', async () => {
    const db = await setup();
    const other = await createAthlete(db, '队友');
    await saveSessionTemplate(db, 1, strength);
    await saveSessionTemplate(db, other, track);
    expect((await listSessionTemplates(db, 1)).map((t) => t.name)).toEqual(['力量']);
    expect((await listSessionTemplates(db, other)).map((t) => t.name)).toEqual(['田径']);
  });

  it('is part of the backup file, so another phone gets it after a restore', async () => {
    const db = await setup();
    await saveSessionTemplate(db, 1, strength);
    await saveDaySession(db, 1, '2026-12-21', track);
    const backup = await exportBackup(db);
    expect(backup.tables.session_template).toHaveLength(1);
    expect(backup.tables.day_session).toHaveLength(1);
  });

  it('keeps each session’s own RPE and minutes, changed when the session is edited', async () => {
    const db = await setup();
    // Saved with its load, as the session editor does.
    const id = await saveDaySession(db, 1, '2026-12-21', { ...strength, rpe: 8, minutes: 60 });
    expect((await listDaySessions(db, 1, '2026-12-21'))[0]).toMatchObject({ rpe: 8, minutes: 60 });
    // Edited later: both numbers change, and the day's sessions still hold their own.
    await saveDaySession(db, 1, '2026-12-21', { ...strength, id, rpe: 6, minutes: 45 });
    expect((await listDaySessions(db, 1, '2026-12-21'))[0]).toMatchObject({ rpe: 6, minutes: 45 });
    // Cleared: back to no load, the way an emptied box saves.
    await saveDaySession(db, 1, '2026-12-21', { ...strength, id, rpe: null, minutes: null });
    expect((await listDaySessions(db, 1, '2026-12-21'))[0]).toMatchObject({ rpe: null, minutes: null });
    // A save that says nothing about the load leaves it as it was.
    await saveDaySession(db, 1, '2026-12-21', { ...strength, id, rpe: 7, minutes: 30 });
    await saveDaySession(db, 1, '2026-12-21', { ...strength, id, name: '力量 A' });
    expect((await listDaySessions(db, 1, '2026-12-21'))[0]).toMatchObject({ name: '力量 A', rpe: 7, minutes: 30 });
  });
});
