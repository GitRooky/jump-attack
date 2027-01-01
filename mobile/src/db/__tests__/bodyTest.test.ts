import { addCustomMetric, deleteCustomMetric, listBodyTestRows, listCustomMetrics, saveBodyTestDay } from '../bodyTest';
import { migrate } from '../migrations';
import { createAthlete } from '../repo';
import { openMemoryDb } from '../testing/memoryDb';

async function setup() {
  const db = openMemoryDb();
  await migrate(db);
  return db;
}

describe('body-test numbers', () => {
  it('saves a day, replaces a number, and clears one with null', async () => {
    const db = await setup();
    await saveBodyTestDay(db, 1, '2026-12-20', { bt_squat_1rm: 145, bt_cmj_free: 50.5 });
    expect(await listBodyTestRows(db, 1)).toEqual([
      { date: '2026-12-20', metric: 'bt_cmj_free', value: 50.5 },
      { date: '2026-12-20', metric: 'bt_squat_1rm', value: 145 },
    ]);

    await saveBodyTestDay(db, 1, '2026-12-20', { bt_squat_1rm: 147.5, bt_cmj_free: null });
    expect(await listBodyTestRows(db, 1)).toEqual([{ date: '2026-12-20', metric: 'bt_squat_1rm', value: 147.5 }]);
  });

  it('keeps the days apart, oldest first, and each athlete’s own', async () => {
    const db = await setup();
    await saveBodyTestDay(db, 1, '2026-12-20', { bt_squat_1rm: 145 });
    await saveBodyTestDay(db, 1, '2026-10-28', { bt_squat_1rm: 140 });
    const other = await createAthlete(db, '队友');
    await saveBodyTestDay(db, other, '2026-12-20', { bt_squat_1rm: 100 });

    expect((await listBodyTestRows(db, 1)).map((r) => [r.date, r.value])).toEqual([
      ['2026-10-28', 140],
      ['2026-12-20', 145],
    ]);
    expect(await listBodyTestRows(db, other)).toEqual([{ date: '2026-12-20', metric: 'bt_squat_1rm', value: 100 }]);
  });
});

describe('custom body-test metrics', () => {
  it('adds one with the way that is better, and lists it', async () => {
    const db = await setup();
    const m = await addCustomMetric(db, 1, { name: ' 深蹲跳峰值功率 ', unit: ' W ', decimals: 1, lowerIsBetter: false });
    expect(m).toEqual({ id: expect.any(Number), name: '深蹲跳峰值功率', unit: 'W', decimals: 1, lowerIsBetter: false });
    await addCustomMetric(db, 1, { name: '落地时间', unit: 'ms', decimals: 0, lowerIsBetter: true });
    expect(await listCustomMetrics(db, 1)).toEqual([
      { id: m.id, name: '深蹲跳峰值功率', unit: 'W', decimals: 1, lowerIsBetter: false },
      { id: m.id + 1, name: '落地时间', unit: 'ms', decimals: 0, lowerIsBetter: true },
    ]);
  });

  it('deletes a custom metric together with the numbers recorded against it', async () => {
    const db = await setup();
    const m = await addCustomMetric(db, 1, { name: '深蹲跳峰值功率', unit: 'W', decimals: 1, lowerIsBetter: false });
    await saveBodyTestDay(db, 1, '2026-12-20', { bt_squat_1rm: 145, [`custom:${m.id}`]: 5100 });
    await deleteCustomMetric(db, 1, m.id);
    expect(await listCustomMetrics(db, 1)).toEqual([]);
    expect(await listBodyTestRows(db, 1)).toEqual([{ date: '2026-12-20', metric: 'bt_squat_1rm', value: 145 }]);
  });
});
