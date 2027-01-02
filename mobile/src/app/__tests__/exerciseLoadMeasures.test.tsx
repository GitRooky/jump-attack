// 动作负荷 with a jump measured over a height / distance: the same screen draws those two lines too, in cm whichever
// unit the set was typed in (inches converted when it was logged).
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

import { TrendChart } from '@/components/TrendChart';
import { migrate } from '@/db/migrations';
import { createAthlete, getAthlete, type Athlete } from '@/db/repo';
import { openMemoryDb } from '@/db/testing/memoryDb';
import { logSet, startPlan, startWorkout } from '@/db/training';
import { addDays } from '@/domain/dates';
import { todayISO } from '@/state/training';

import ExerciseLoad from '../exerciseLoad';

const mockDb = openMemoryDb();
const mockAthlete: { current: Athlete | null } = { current: null };

jest.mock('expo-sqlite', () => ({ useSQLiteContext: () => mockDb }));
jest.mock('@/state/athlete', () => ({ useAthlete: () => mockAthlete }));
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
jest.mock('expo-router', () => {
  const React = jest.requireActual('react');
  return { useFocusEffect: (cb: () => void) => React.useEffect(cb, [cb]) };
});

const today = todayISO();

function texts(root: ReactTestInstance): string {
  return root
    .findAllByType(Text)
    .map((t) => [t.props.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join(''))
    .join('\n');
}

async function press(root: ReactTestInstance, label: string) {
  await act(async () =>
    root
      .find((n) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t) => [t.props.children].flat().join('') === label))
      .props.onPress(),
  );
}

/** Opens the picker and takes an exercise from the list it drops down. */
async function pick(root: ReactTestInstance, name: string) {
  await act(async () =>
    root.find((n) => typeof n.props.onPress === 'function' && String(n.props.accessibilityLabel ?? '').startsWith('选一个动作（现在 ')).props.onPress(),
  );
  await press(root, name);
}

async function render(): Promise<ReactTestRenderer> {
  let r!: ReactTestRenderer;
  await act(async () => {
    r = create(<ExerciseLoad />);
  });
  await act(async () => {});
  return r;
}

type Set = { code: string; set: number; reps: number; load?: number | null; height?: number | null; distance?: number | null };

async function logged(planId: number, date: string, sets: Set[]) {
  const w = await startWorkout(mockDb, { planId, date, sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
  for (const s of sets) {
    await logSet(mockDb, w.id, {
      exercise_code: s.code,
      set_no: s.set,
      reps: s.reps,
      load_kg: s.load ?? null,
      rpe: 8,
      height_cm: s.height ?? null,
      distance_cm: s.distance ?? null,
    });
  }
}

let otherAthlete = 0;

beforeAll(async () => {
  await migrate(mockDb);
  mockAthlete.current = await getAthlete(mockDb, 1);
  const planId = await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: addDays(today, -210), weekdays: [1, 3, 5] });
  // 助跑摸高 for height 25 and 0 days ago (the second day also a distance), a bound for distance today, and a lift.
  await logged(planId, addDays(today, -25), [
    { code: 'approach_jump', set: 1, reps: 5, height: 312 },
    { code: 'approach_jump', set: 2, reps: 5, height: 316 },
  ]);
  await logged(planId, today, [
    { code: 'approach_jump', set: 1, reps: 3, height: 76.2, distance: 250 },
    { code: 'bound', set: 1, reps: 5, distance: 255 },
    { code: 'back_squat', set: 1, reps: 5, load: 100 },
  ]);
  otherAthlete = await createAthlete(mockDb, '没练过的人');
});

it('draws the height and the distance in cm beside the weight, reps and sets', async () => {
  const r = await render();
  // The three trained today are listed by code, so 助跑摸高 (approach_jump) is picked to begin with.
  const t = texts(r.root);
  expect(t).toContain('助跑摸高 · 5 个维度');
  expect(t).toContain('高度（当天最高，cm）');
  expect(t).toContain('距离（当天最远，cm）');
  const charts = r.root.findAllByType(TrendChart);
  // No weight for a jump done bodyweight: reps, sets, height and distance — four lines.
  expect(charts).toHaveLength(4);
  // 312 / 316 cm 25 days ago, then the 30-inch box converted to 76.2 cm today.
  expect(charts[2].props.points.map((p: { value: number }) => p.value)).toEqual([316, 76.2]);
  expect(charts[3].props.points.map((p: { value: number }) => p.value)).toEqual([250]);
  // The list line carries the best of each.
  expect(t).toContain('高度 316 cm');
  expect(t).toContain('距离 250 cm');
  expect(t).toContain('最高的一次 316.0 cm。');
  expect(t).toContain('最远的一次 250.0 cm。');
  await act(async () => r.unmount());
});

it('leaves a lift on its three lines, and gives a distance-only exercise no height one', async () => {
  const r = await render();
  await pick(r.root, '杠铃后蹲');
  expect(texts(r.root)).toContain('杠铃后蹲 · 三个维度');
  expect(r.root.findAllByType(TrendChart)).toHaveLength(3);
  await pick(r.root, '跨步跳');
  const t = texts(r.root);
  expect(t).toContain('距离（当天最远，cm）');
  expect(t).not.toContain('高度（当天最高，cm）');
  expect(r.root.findAllByType(TrendChart)).toHaveLength(3);
  await act(async () => r.unmount());
});

it('tells an athlete with no logged sets to log them first', async () => {
  const mine = mockAthlete.current;
  mockAthlete.current = await getAthlete(mockDb, otherAthlete);
  const r = await render();
  expect(texts(r.root)).toContain('还没有记过任何一组');
  await act(async () => r.unmount());
  mockAthlete.current = mine;
});
