import { listBodyHeight, listBodyMass, recordBodyHeight, recordBodyMass } from '../bodyMass';
import { migrate } from '../migrations';
import { createAthlete } from '../repo';
import { openMemoryDb } from '../testing/memoryDb';

async function setup() {
  const db = openMemoryDb();
  await migrate(db);
  return db;
}

it('keeps one weigh-in a day per athlete, oldest first, the latest of a day winning', async () => {
  const db = await setup();
  const other = await createAthlete(db, '队友');
  await recordBodyMass(db, 1, 80.4, '2026-10-26');
  await recordBodyMass(db, 1, 81, '2026-10-20');
  await recordBodyMass(db, 1, 80, '2026-10-26');
  await recordBodyMass(db, other, 70, '2026-10-26');
  expect(await listBodyMass(db, 1)).toEqual([
    { date: '2026-10-20', kg: 81 },
    { date: '2026-10-26', kg: 80 },
  ]);
});

it('keeps height readings the same way, apart from the weigh-ins', async () => {
  const db = await setup();
  const other = await createAthlete(db, '队友');
  await recordBodyHeight(db, 1, 178, '2026-10-20');
  await recordBodyHeight(db, 1, 179, '2026-10-26');
  await recordBodyHeight(db, 1, 179.5, '2026-10-26');
  await recordBodyHeight(db, other, 165, '2026-10-26');
  await recordBodyMass(db, 1, 80, '2026-10-26');
  expect(await listBodyHeight(db, 1)).toEqual([
    { date: '2026-10-20', cm: 178 },
    { date: '2026-10-26', cm: 179.5 },
  ]);
  // The two never mix up: a weigh-in is not a height, and each athlete keeps their own.
  expect(await listBodyMass(db, 1)).toEqual([{ date: '2026-10-26', kg: 80 }]);
  expect(await listBodyHeight(db, other)).toEqual([{ date: '2026-10-26', cm: 165 }]);
});
