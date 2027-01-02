// Drives the 动作负荷 screen against an in-memory database: the list of everything trained, picking one, and the three
// lines it is read by (weight, reps, sets) over a stretch of days.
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

/** The picker's own row: the exercise picked, with its numbers — a tap opens the whole list. */
const pickerHead = (root: ReactTestInstance) =>
  root.find((n) => typeof n.props.onPress === 'function' && String(n.props.accessibilityLabel ?? '').startsWith('选一个动作（现在 '));

async function openPicker(root: ReactTestInstance) {
  await act(async () => pickerHead(root).props.onPress());
}

/** Opens the picker and takes an exercise from the list it drops down. */
async function pick(root: ReactTestInstance, name: string) {
  await openPicker(root);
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

/** One workout on `date` with the sets given. */
async function logged(planId: number, date: string, sets: { code: string; set: number; reps: number; load: number | null }[]) {
  const w = await startWorkout(mockDb, { planId, date, sessionCode: 'A', readiness: 'ready', cmjDrop: null, adjustments: [] });
  for (const s of sets) await logSet(mockDb, w.id, { exercise_code: s.code, set_no: s.set, reps: s.reps, load_kg: s.load, rpe: 8 });
}

let otherAthlete = 0;

beforeAll(async () => {
  await migrate(mockDb);
  mockAthlete.current = await getAthlete(mockDb, 1);
  const planId = await startPlan(mockDb, 1, { templateCode: 'jump-4-1', startDate: addDays(today, -210), weekdays: [1, 3, 5] });
  // 后蹲 60, 25 and 0 days ago; 深蹲跳 bodyweight 25 and 0 days ago; Pogo once, 200 days ago.
  await logged(planId, addDays(today, -200), [{ code: 'pogo', set: 1, reps: 15, load: null }]);
  await logged(planId, addDays(today, -60), [{ code: 'back_squat', set: 1, reps: 5, load: 100 }, { code: 'back_squat', set: 2, reps: 5, load: 105 }]);
  await logged(planId, addDays(today, -25), [{ code: 'back_squat', set: 1, reps: 5, load: 110 }, { code: 'squat_jump', set: 1, reps: 3, load: null }]);
  await logged(planId, today, [{ code: 'back_squat', set: 1, reps: 3, load: 115 }, { code: 'squat_jump', set: 1, reps: 3, load: null }]);
  otherAthlete = await createAthlete(mockDb, '没练过的人');
});

it('keeps the exercises behind a picker: the picked one, then the list it drops down', async () => {
  const r = await render();
  // Closed, the picker is one row: the exercise picked (most recently trained first), its own numbers, no list.
  expect(texts(r.root)).toContain('杠铃后蹲');
  expect(texts(r.root)).not.toContain('深蹲跳');
  expect(texts(r.root)).not.toContain('练过的动作');

  await openPicker(r.root);
  const t = texts(r.root);
  expect(t).toContain('练过的动作（3 个）· 按最近一次练排；数字是记过的全部日子、组数和最重的一组。');
  expect(t).toContain('杠铃后蹲');
  expect(t).toContain('深蹲跳');
  expect(t).toContain('3 天 · 4 组 · 最近');
  expect(t).toContain('2 天 · 2 组 · 最近');
  expect(t).toContain('最重 115.0 kg');
  expect(t).toContain('自重');
  await act(async () => r.unmount());
});

it('reads the picked exercise on three lines: weight, reps and sets', async () => {
  const r = await render();
  // The most recently trained one is picked to begin with.
  const charts = r.root.findAllByType(TrendChart);
  expect(charts).toHaveLength(3);
  // 后蹲 inside the default 90 days: 105 / 110 / 115 kg, 10 / 5 / 3 reps, 2 / 1 / 1 sets.
  expect(charts[0].props.points.map((p: { value: number }) => p.value)).toEqual([105, 110, 115]);
  expect(charts[0].props.color).toBe('#2340C8');
  expect(charts[1].props.points.map((p: { value: number }) => p.value)).toEqual([10, 5, 3]);
  expect(charts[2].props.points.map((p: { value: number }) => p.value)).toEqual([2, 1, 1]);
  expect(texts(r.root)).toContain('杠铃后蹲 · 三个维度');
  expect(texts(r.root)).toContain('3 天 · 4 组 · 18 次');
  expect(texts(r.root)).toContain('最重的一组 115.0 kg，总容量 1920 kg（次数 × 重量）。');
  await act(async () => r.unmount());
});

it('switches to another exercise, and says when one has only ever been bodyweight', async () => {
  const r = await render();
  await pick(r.root, '深蹲跳');
  const charts = r.root.findAllByType(TrendChart);
  // No weight line for a bodyweight exercise: reps and sets only.
  expect(charts).toHaveLength(2);
  expect(charts[0].props.points.map((p: { value: number }) => p.value)).toEqual([3, 3]);
  expect(texts(r.root)).toContain('这个动作一直是自重，没有负重可画。');
  expect(texts(r.root)).toContain('深蹲跳 · 三个维度');
  await act(async () => r.unmount());
});

it('drops the days outside the range, and says so when none are inside', async () => {
  const r = await render();
  await press(r.root, '最近 30 天');
  // 后蹲 inside the last 30 days: 25 days ago and today.
  expect(r.root.findAllByType(TrendChart)[0].props.points.map((p: { value: number }) => p.value)).toEqual([110, 115]);
  // Pogo was trained once, 200 days ago: nothing of it in the last 30 days.
  await pick(r.root, 'Pogo 跳');
  expect(texts(r.root)).toContain('这段区间里没有练过这个动作，换个大一点的区间。');
  expect(r.root.findAllByType(TrendChart)).toHaveLength(0);
  // 「全部」 reaches back to it.
  await press(r.root, '全部');
  expect(r.root.findAllByType(TrendChart)).toHaveLength(2);
  expect(texts(r.root)).toContain('共 1 天练了它');
  await act(async () => r.unmount());
});

it('tells an athlete with no logged sets to log them first', async () => {
  const mine = mockAthlete.current;
  mockAthlete.current = await getAthlete(mockDb, otherAthlete);
  const r = await render();
  expect(texts(r.root)).toContain('还没有记过任何一组');
  expect(r.root.findAllByType(TrendChart)).toHaveLength(0);
  await act(async () => r.unmount());
  mockAthlete.current = mine;
});

