import { migrate } from '../migrations';
import { listExerciseNotes, setExerciseNote } from '../notes';
import { createAthlete } from '../repo';
import { openMemoryDb } from '../testing/memoryDb';

async function setup() {
  const db = openMemoryDb();
  await migrate(db);
  return db;
}

/** 笔记: one note per exercise code, kept per athlete, replaced rather than piled up, and cleared by an empty one. */
describe('an athlete’s notes about exercises', () => {
  it('writes a note per exercise and reads them all back by code', async () => {
    const db = await setup();
    expect(await listExerciseNotes(db, 1)).toEqual({});

    await setExerciseNote(db, 1, 'squat_jump', '起跳时手臂摆到最高');
    await setExerciseNote(db, 1, 'back_squat', '  背紧、脚踩实  ');
    expect(await listExerciseNotes(db, 1)).toEqual({ squat_jump: '起跳时手臂摆到最高', back_squat: '背紧、脚踩实' });
  });

  it('replaces the note of an exercise instead of adding a second one, and clears it when emptied', async () => {
    const db = await setup();
    await setExerciseNote(db, 1, 'squat_jump', '第一次');
    await setExerciseNote(db, 1, 'squat_jump', '第二次');
    expect(await listExerciseNotes(db, 1)).toEqual({ squat_jump: '第二次' });
    expect(await db.getAllAsync('SELECT * FROM exercise_note')).toHaveLength(1);

    await setExerciseNote(db, 1, 'squat_jump', '');
    expect(await listExerciseNotes(db, 1)).toEqual({});
    expect(await db.getAllAsync('SELECT * FROM exercise_note')).toHaveLength(0);
  });

  it('keeps one athlete’s notes out of another’s', async () => {
    const db = await setup();
    const other = await createAthlete(db, '队友');
    await setExerciseNote(db, 1, 'squat_jump', '我的');
    await setExerciseNote(db, other, 'squat_jump', '别人的');
    expect(await listExerciseNotes(db, 1)).toEqual({ squat_jump: '我的' });
    expect(await listExerciseNotes(db, other)).toEqual({ squat_jump: '别人的' });
  });

  it('counts as a change to be backed up and synced', async () => {
    const db = await setup();
    const before = await db.getFirstAsync<{ dirty_rev: number }>('SELECT dirty_rev FROM _local_sync_state WHERE id = 1');
    await setExerciseNote(db, 1, 'squat_jump', '起跳时手臂摆到最高');
    const after = await db.getFirstAsync<{ dirty_rev: number }>('SELECT dirty_rev FROM _local_sync_state WHERE id = 1');
    expect(after!.dirty_rev).toBeGreaterThan(before?.dirty_rev ?? 0);
  });
});
