import { exportBackup } from '../backup';
import { listInjuries, listTestJumps, saveInjury } from '../injury';
import { migrate } from '../migrations';
import { addTrial, createAthlete, ensureSession } from '../repo';
import { openMemoryDb } from '../testing/memoryDb';

async function setup() {
  const db = openMemoryDb();
  await migrate(db);
  return db;
}

it('keeps one training and one morning record per site per day, the latest tap winning', async () => {
  const db = await setup();
  const other = await createAthlete(db, '队友');
  await saveInjury(db, 1, { date: '2026-11-03', kind: 'morning', site: 'knee', pain: 2, impact: 0, onset: 'overuse' });
  await saveInjury(db, 1, { date: '2026-11-02', kind: 'session', site: 'knee', pain: 4, impact: 1, onset: 'overuse' });
  await saveInjury(db, 1, { date: '2026-11-02', kind: 'session', site: 'knee', pain: 5, impact: 2, onset: 'acute' });
  await saveInjury(db, 1, { date: '2026-11-02', kind: 'session', site: 'achilles', pain: 3, impact: 0, onset: 'overuse' });
  await saveInjury(db, other, { date: '2026-11-02', kind: 'session', site: 'knee', pain: 1, impact: 0, onset: 'overuse' });
  expect(await listInjuries(db, 1)).toEqual([
    { date: '2026-11-02', kind: 'session', site: 'knee', pain: 5, impact: 2, onset: 'acute' },
    { date: '2026-11-02', kind: 'session', site: 'achilles', pain: 3, impact: 0, onset: 'overuse' },
    { date: '2026-11-03', kind: 'morning', site: 'knee', pain: 2, impact: 0, onset: 'overuse' },
  ]);
});

it('refuses a score off the 0–10 scale or an impact above 3', async () => {
  const db = await setup();
  await expect(saveInjury(db, 1, { date: '2026-11-02', kind: 'session', site: 'knee', pain: 11, impact: 0, onset: 'overuse' })).rejects.toThrow();
  await expect(
    saveInjury(db, 1, { date: '2026-11-02', kind: 'session', site: 'knee', pain: 3, impact: 4 as unknown as 0, onset: 'overuse' }),
  ).rejects.toThrow();
});

it('is part of the backup', async () => {
  const db = await setup();
  await saveInjury(db, 1, { date: '2026-11-02', kind: 'session', site: 'hamstring', pain: 3, impact: 1, onset: 'acute' });
  expect((await exportBackup(db)).tables.injury).toHaveLength(1);
});

it('carries the old knee pain records over as knee injuries, impact read off the pain', async () => {
  // A device that stopped at the version before the injury table (v18), with knee scores already in it.
  const db = await setup();
  await db.execAsync('DROP TABLE injury; DROP TABLE body_test; DROP TABLE body_test_metric; DROP TABLE daily_load; DROP TABLE day_session; DROP TABLE session_template; ALTER TABLE plan DROP COLUMN week_marks; ALTER TABLE workout DROP COLUMN items; ALTER TABLE workout DROP COLUMN start_time; ALTER TABLE workout DROP COLUMN reach; ALTER TABLE athlete DROP COLUMN target_touch_cm; ALTER TABLE athlete DROP COLUMN height_cm; ALTER TABLE set_log DROP COLUMN height_cm; ALTER TABLE set_log DROP COLUMN distance_cm; ALTER TABLE athlete DROP COLUMN jump_level; PRAGMA user_version = 17;');
  await db.runAsync("INSERT INTO knee_pain (athlete_id, date, kind, score) VALUES (1, '2026-10-01', 'session', 6)");
  await db.runAsync("INSERT INTO knee_pain (athlete_id, date, kind, score) VALUES (1, '2026-10-02', 'morning', 2)");
  await migrate(db);
  expect(await listInjuries(db, 1)).toEqual([
    { date: '2026-10-01', kind: 'session', site: 'knee', pain: 6, impact: 2, onset: 'overuse' },
    { date: '2026-10-02', kind: 'morning', site: 'knee', pain: 2, impact: 0, onset: 'overuse' },
  ]);
  // The old table stays, so nothing that was recorded is lost.
  expect(await db.getAllAsync('SELECT score FROM knee_pain')).toHaveLength(2);
});

it('counts each jump-test attempt as a jump on its day, other tests not', async () => {
  const db = await setup();
  const at = (s: string, iso: string) => db.runAsync('UPDATE test_session SET started_at = ? WHERE id = ?', iso, s);
  await ensureSession(db, 'touch', 1, 'approach_touch');
  await at('touch', new Date(2026, 10, 2, 18).toISOString());
  for (const v of [310, 312, 314]) await addTrial(db, { session_id: 'touch', value: v });
  await ensureSession(db, 'cmj', 1, 'cmj');
  await at('cmj', new Date(2026, 10, 3, 9).toISOString());
  await addTrial(db, { session_id: 'cmj', value: 45 });
  await ensureSession(db, 'sprint', 1, 'sprint_20');
  await at('sprint', new Date(2026, 10, 2, 18).toISOString());
  await addTrial(db, { session_id: 'sprint', value: 3.1 });
  expect(await listTestJumps(db, 1, '2026-11-02')).toBe(3);
  expect(await listTestJumps(db, 1, '2026-11-03')).toBe(1);
});
